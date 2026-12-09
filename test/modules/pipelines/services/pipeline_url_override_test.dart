import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_url_override.dart';

void main() {
  const urls = PipelineUrlOverride();
  test('validates URL templates and rejects literal credentials', () {
    expect(urls.set('').failureOrNull, isNotNull);
    expect(urls.set('ftp://example.test').failureOrNull, isNotNull);
    expect(urls.set('ftp://{{env.HOST}}/path').failureOrNull, isNotNull);
    expect(
      urls.set('https://user:password@example.test').failureOrNull,
      isNotNull,
    );
    expect(
      urls.set('https://example.test/?access_token=raw').failureOrNull,
      isNotNull,
    );
    expect(
      urls
          .set(
            'https://example.test/?token=%70ipelinevariable0placeholder&x={{env.X}}',
          )
          .failureOrNull,
      isNotNull,
    );
    expect(
      urls.set('https://example.test/?token={{env.TOKEN}}').isSuccess,
      isTrue,
    );
    expect(urls.set('{{env.BASE_URL}}/users').isSuccess, isTrue);
    expect(urls.set('{{env["base%name"]}}/users').isSuccess, isTrue);
    expect(urls.set('https://example.test/{{invalid').failureOrNull, isNotNull);
  });

  test('sets and resets only URL overrides', () {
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
              'target': {'kind': 'url'},
              'operation': 'set',
              'value': {'kind': 'template', 'text': 'https://old.test'},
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
    final changed = editor
        .setUrlOverride(
          pipeline,
          's',
          urls.set('{{env.BASE_URL}}/users').valueOrNull!,
        )
        .valueOrNull!;
    final overrides = (changed['steps'] as List).single['overrides'] as List;
    expect(overrides, hasLength(2));
    expect(overrides.first['target']['kind'], 'header');
    expect(overrides.last['value']['text'], '{{env.BASE_URL}}/users');
    final updated = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 2,
      definition: changed,
    );
    final reset = editor.resetUrlOverride(updated, 's').valueOrNull!;
    expect(
      ((reset['steps'] as List).single['overrides'] as List)
          .single['target']['kind'],
      'header',
    );
  });
}
