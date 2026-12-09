import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';

void main() {
  const extractor = PipelineBindingExtractor();

  test('finds template and structured bindings without inspecting literals', () {
    final references = extractor.extract([
      {
        'operation': 'set',
        'value': {
          'kind': 'template',
          'text':
              r'Bearer {{steps.login.response.body["key}}name"]}} {{base.url}}',
        },
      },
      {
        'operation': 'set',
        'value': {
          'kind': 'reference',
          'source': 'step',
          'stepId': 'login',
          'path': ['body', 'items', 0],
        },
      },
      {
        'operation': 'set',
        'value': {'kind': 'literal', 'value': '{{env.IGNORED}}'},
      },
      {'operation': 'remove'},
    ]);
    expect(references, hasLength(3));
    expect(references[0].path, ['key}}name']);
    expect(references[1].environmentKey, 'base.url');
    expect(references[2].path, ['items', 0]);
  });

  test('preflight checks bindings directly from override definitions', () {
    final definition = PipelineDefinition([
      PipelineStep(
        id: 'first',
        name: 'First',
        requestId: 'r1',
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'X-Token'},
            'operation': 'set',
            'value': {
              'kind': 'template',
              'text': '{{steps.later.response.body.token}}',
            },
          },
        ],
      ),
      PipelineStep(
        id: 'later',
        name: 'Later',
        requestId: 'r2',
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'X-Token'},
            'operation': 'set',
            'value': {'kind': 'template', 'text': '{{env.MISSING}}'},
          },
        ],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r1', 'r2'},
      environmentKeys: {},
    );
    expect(issues.map((issue) => issue.stepId), ['first', 'later']);
  });

  test('preflight reports malformed references', () {
    final definition = PipelineDefinition([
      PipelineStep(
        id: 'a',
        name: 'A',
        requestId: 'r',
        overrides: [
          {
            'target': {'kind': 'header', 'key': 'X-Token'},
            'operation': 'set',
            'value': {'kind': 'template', 'text': '{{steps.a.response.body['},
          },
        ],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
    );
    expect(issues.single.message, 'Invalid binding expression.');
  });
}
