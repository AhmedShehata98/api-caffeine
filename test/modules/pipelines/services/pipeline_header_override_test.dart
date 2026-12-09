import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_header_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';

void main() {
  const headers = PipelineHeaderOverride();
  test('validates names, bindings, newlines and sensitive values', () {
    expect(headers.set('Bad header', 'ok').failureOrNull, isNotNull);
    expect(headers.set('X-Test', 'bad\nvalue').failureOrNull, isNotNull);
    expect(headers.set('X-Test', '{{steps.').failureOrNull, isNotNull);
    expect(
      headers.set('Authorization', 'Bearer raw-token').failureOrNull,
      isNotNull,
    );
    expect(
      headers.set('X-API-Key', 'raw{{env.TOKEN}}').failureOrNull,
      isNotNull,
    );
    expect(
      headers.set('Authorization', 'Bearer {{env.TOKEN}}').isSuccess,
      isTrue,
    );
    expect(
      headers
          .set('X-Test', 'prefix {{steps.login.response.body.id}}')
          .isSuccess,
      isTrue,
    );
    expect(headers.suppress('X-Test').isSuccess, isTrue);
  });

  test(
    'replaces and resets header overrides without changing other inputs',
    () {
      final definition = PipelineDefinition([
        PipelineStep(
          id: 's',
          name: 'Step',
          requestId: 'r',
          overrides: [
            {
              'target': {'kind': 'header', 'key': 'X-Test'},
              'operation': 'remove',
            },
            {
              'target': {'kind': 'query', 'key': 'q'},
              'operation': 'remove',
            },
          ],
        ),
      ]);
      final pipeline = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'P',
        formatVersion: 1,
        revision: 1,
        definition: definition.toJson(),
      );
      final editor = PipelineStepEditor();
      final changed = editor
          .setHeaderOverride(
            pipeline,
            's',
            headers.set('x-test', '{{env.VALUE}}').valueOrNull!,
          )
          .valueOrNull!;
      final changedSteps =
          (changed['steps'] as List).single as Map<String, dynamic>;
      final overrides = (changedSteps['overrides'] as List);
      expect(overrides, hasLength(2));
      expect(overrides.first['target']['kind'], 'query');
      expect(overrides.last['target']['key'], 'x-test');
      final updated = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'P',
        formatVersion: 1,
        revision: 2,
        definition: changed,
      );
      final reset = editor
          .resetHeaderOverride(updated, 's', 'X-TEST')
          .valueOrNull!;
      expect(
        ((reset['steps'] as List).single['overrides'] as List)
            .single['target']['kind'],
        'query',
      );
      expect(
        (pipeline.definition['steps'] as List).single['overrides'],
        hasLength(2),
      );
    },
  );
}
