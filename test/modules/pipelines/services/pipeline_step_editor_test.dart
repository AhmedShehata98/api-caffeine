import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  test('edits a copy and permits repeated request references', () {
    final pipeline = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        PipelineStep(id: 'first', name: 'First', requestId: 'r'),
      ]).toJson(),
    );
    final editor = PipelineStepEditor();
    final result = editor
        .add(
          pipeline,
          const SavedRequest(
            id: 'r',
            collectionId: 'c',
            name: 'Again',
            draft: HttpRequestDraft(),
          ),
        )
        .valueOrNull!;
    final steps = (result['steps'] as List).cast<Map<String, dynamic>>();
    expect(steps, hasLength(2));
    expect(steps.map((step) => step['requestId']), ['r', 'r']);
    expect(steps[1]['id'], isNot('first'));
    expect((pipeline.definition['steps'] as List), hasLength(1));
    expect(editor.rename(pipeline, 'first', '  ').failureOrNull, isNotNull);
    expect(editor.move(pipeline, 'first', 1).failureOrNull, isNotNull);
    expect(editor.setTimeout(pipeline, 'first', 999).failureOrNull, isNotNull);
    expect(
      editor.setTimeout(pipeline, 'first', 300001).failureOrNull,
      isNotNull,
    );
    final timed = editor.setTimeout(pipeline, 'first', 1200).valueOrNull!;
    expect((timed['steps'] as List).single['timeoutMs'], 1200);
    final withTimeout = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'P',
      formatVersion: 1,
      revision: 1,
      definition: timed,
    );
    final inherited = editor
        .setTimeout(withTimeout, 'first', null)
        .valueOrNull!;
    expect(
      (inherited['steps'] as List).single.containsKey('timeoutMs'),
      isFalse,
    );
  });

  test('reports consumers before removing a referenced step', () {
    final definition = PipelineDefinition([
      PipelineStep(id: 'first', name: 'First', requestId: 'r'),
      PipelineStep(
        id: 'second',
        name: 'Second',
        requestId: 'r',
        enabled: false,
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'X'},
            'operation': 'set',
            'value': {
              'kind': 'template',
              'text': '{{steps.first.response.body.id}}',
            },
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
    expect(editor.dependents(pipeline, 'first').valueOrNull, ['second']);
    final edited = editor.remove(pipeline, 'first').valueOrNull!;
    expect((edited['steps'] as List).single['id'], 'second');
  });

  test(
    'validates, updates and removes assertions without altering other settings',
    () {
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
                'target': {'kind': 'header', 'key': 'X'},
                'operation': 'remove',
              },
            ],
          ),
        ]).toJson(),
      );
      final editor = PipelineStepEditor();
      final id = editor.newAssertionId();
      final invalid = {
        'id': id,
        'source': 'status',
        'operator': 'in_range',
        'expected': {'min': 500, 'max': 200},
        'enabled': false,
      };
      expect(
        editor.saveAssertion(pipeline, 's', invalid).failureOrNull,
        isNotNull,
      );
      final created = editor.saveAssertion(pipeline, 's', {
        'id': id,
        'source': 'status',
        'operator': 'equals',
        'expected': 201,
      }).valueOrNull!;
      final updatedPipeline = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'P',
        formatVersion: 1,
        revision: 2,
        definition: created,
      );
      final updated = editor.saveAssertion(updatedPipeline, 's', {
        'id': id,
        'source': 'status',
        'operator': 'in_range',
        'expected': {'min': 200, 'max': 299},
      }).valueOrNull!;
      final step = (updated['steps'] as List).single as Map<String, dynamic>;
      expect((step['assertions'] as List).single['operator'], 'in_range');
      expect(step['overrides'], hasLength(1));
      final finalPipeline = Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'P',
        formatVersion: 1,
        revision: 3,
        definition: updated,
      );
      final removed = editor
          .removeAssertion(finalPipeline, 's', id)
          .valueOrNull!;
      expect((removed['steps'] as List).single['assertions'], isEmpty);
      expect(
        editor.removeAssertion(finalPipeline, 's', 'missing').failureOrNull,
        isNotNull,
      );
      expect(
        (pipeline.definition['steps'] as List).single['assertions'],
        isEmpty,
      );
    },
  );
}
