import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_input_sensitivity.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  const query = PipelineQueryOverride();
  test('validates query names and protects recognized sensitive values', () {
    expect(query.set(' ', 'value').failureOrNull, isNotNull);
    expect(query.set('a\nb', 'value').failureOrNull, isNotNull);
    expect(query.set('page', '{{invalid').failureOrNull, isNotNull);
    expect(query.set('access_token', 'raw-secret').failureOrNull, isNotNull);
    expect(query.set('api-key', 'prefix{{env.KEY}}').failureOrNull, isNotNull);
    expect(query.set('access_token', '{{env.TOKEN}}').isSuccess, isTrue);
    expect(query.set('page', '1').isSuccess, isTrue);
    expect(query.suppress('page').isSuccess, isTrue);
  });

  test('query names are case-sensitive and preserve other overrides', () {
    final pipeline = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(
          id: 's',
          name: 'Step',
          requestId: 'r',
          overrides: [
            {
              'target': {'kind': 'query', 'key': 'Page'},
              'operation': 'remove',
            },
            {
              'target': {'kind': 'query', 'key': 'page'},
              'operation': 'remove',
            },
            {
              'target': {'kind': 'header', 'key': 'X-Test'},
              'operation': 'remove',
            },
          ],
        ),
      ]).toJson(),
    );
    final editor = PipelineStepEditor();
    expect(
      editor.setQueryOverride(pipeline, 's', {
        'target': {'kind': 'header', 'key': 'page'},
      }).failureOrNull,
      isNotNull,
    );
    final changed = editor
        .setQueryOverride(pipeline, 's', query.set('page', '2').valueOrNull!)
        .valueOrNull!;
    final overrides = (changed['steps'] as List).single['overrides'] as List;
    expect(overrides, hasLength(3));
    expect(overrides[0]['target']['key'], 'Page');
    expect(overrides[1]['target']['kind'], 'header');
    expect(overrides[2]['target']['key'], 'page');
    final updated = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 2,
      definition: changed,
    );
    final reset = editor.resetQueryOverride(updated, 's', 'page').valueOrNull!;
    expect(
      ((reset['steps'] as List).single['overrides'] as List).map(
        (item) => item['target']['key'],
      ),
      ['Page', 'X-Test'],
    );
  });

  test('sensitive query inputs taint response previews', () {
    final step = PipelineStep(
      id: 's',
      name: 'Step',
      requestId: 'r',
      overrides: [query.set('access_token', '{{env.TOKEN}}').valueOrNull!],
    );
    expect(
      const PipelineInputSensitivity().containsSecrets(
        step,
        const HttpRequestDraft(),
        const PipelineValueResolver(
          environment: {'TOKEN': 'value'},
          responses: {},
        ),
      ),
      isTrue,
    );
    final inherited = PipelineStep(id: 's', name: 'Step', requestId: 'r');
    expect(
      const PipelineInputSensitivity().containsSecrets(
        inherited,
        const HttpRequestDraft(
          url: 'https://example.test/?access_token=secret',
        ),
        const PipelineValueResolver(environment: {}, responses: {}),
      ),
      isTrue,
    );
  });
}
