import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_duplicator.dart';

void main() {
  test('duplicating one step leaves downstream bindings on the original', () {
    final definition = PipelineDefinition([
      PipelineStep(id: 'source', name: 'Login', requestId: 'r1'),
      PipelineStep(
        id: 'next',
        name: 'Next',
        requestId: 'r2',
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'X'},
            'operation': 'set',
            'value': {
              'kind': 'template',
              'text': '{{steps.source.response.body.token}}',
            },
          },
        ],
      ),
    ]);
    final pipeline = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'Flow',
      formatVersion: 1,
      revision: 1,
      definition: definition.toJson(),
    );
    final copy = PipelineDuplicator().duplicateStep(pipeline, 'source');
    final steps = (copy['steps'] as List).cast<Map<String, dynamic>>();
    expect(steps.map((step) => step['name']), ['Login', 'Login copy', 'Next']);
    expect(steps[1]['id'], isNot('source'));
    final overrides = (steps.last['overrides'] as List)
        .cast<Map<String, dynamic>>();
    expect(
      const PipelineBindingExtractor().extract(overrides).single.stepId,
      'source',
    );
  });
  test('duplicate rewrites internal IDs while preserving request references and literals', () {
    final original = PipelineDefinition([
      PipelineStep(id: 'login', name: 'Login', requestId: 'r1'),
      PipelineStep(
        id: 'next',
        name: 'Next',
        requestId: 'r2',
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'Authorization'},
            'operation': 'set',
            'value': {
              'kind': 'template',
              'text': 'Bearer {{steps.login.response.body.token}}',
            },
          },
          {
            'target': {'kind': 'body'},
            'operation': 'set',
            'value': {
              'kind': 'reference',
              'source': 'step',
              'stepId': 'login',
              'path': ['body', 'id'],
            },
          },
          {
            'target': {'kind': 'query', 'key': 'text'},
            'operation': 'set',
            'value': {
              'kind': 'literal',
              'value': '{{steps.login.response.body.token}}',
            },
          },
        ],
      ),
    ]);
    final pipeline = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'Flow',
      formatVersion: 1,
      revision: 1,
      definition: original.toJson(),
    );
    final copy = PipelineDuplicator().duplicate(pipeline);
    final steps = (copy['steps'] as List).cast<Map<String, dynamic>>();
    final firstId = steps.first['id'] as String;
    expect(firstId, isNot('login'));
    expect(steps.last['id'], isNot('next'));
    expect(steps.map((step) => step['requestId']), ['r1', 'r2']);
    final overrides = (steps.last['overrides'] as List)
        .cast<Map<String, dynamic>>();
    final refs = const PipelineBindingExtractor().extract(overrides);
    expect(refs.map((ref) => ref.stepId), [firstId, firstId]);
    expect(
      (overrides.last['value'] as Map)['value'],
      '{{steps.login.response.body.token}}',
    );
    expect(
      (original.steps.last.overrides.first['value'] as Map)['text'],
      'Bearer {{steps.login.response.body.token}}',
    );
  });
}
