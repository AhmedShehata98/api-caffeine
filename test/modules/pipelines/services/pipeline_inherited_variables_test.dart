import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  test('locates inherited variables in each effective request section', () {
    final definition = PipelineDefinition([
      PipelineStep(id: 'a', name: 'A', requestId: 'r'),
    ]);
    const draft = HttpRequestDraft(
      url: 'https://api.test/{{MISSING}}',
      auth: RequestAuth.bearer(token: '{{AUTH}}'),
      headers: [KeyValue(key: 'X-Value', value: '{{MISSING}}')],
      body: RequestBody(type: BodyType.json, text: '{"item":"{{BODY}}"}'),
    );
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
      requestDrafts: {'r': draft},
      environmentValues: {},
    );
    expect(
      issues
          .where((issue) => issue.message.contains('MISSING'))
          .map((issue) => issue.target)
          .toSet(),
      {PipelinePreflightTarget.url, PipelinePreflightTarget.header},
    );
    expect(
      issues.singleWhere((issue) => issue.message.contains('AUTH')).target,
      PipelinePreflightTarget.request,
    );
    expect(
      issues.singleWhere((issue) => issue.message.contains('BODY')).target,
      PipelinePreflightTarget.body,
    );
  });
  test(
    'does not require an inherited query value replaced by the pipeline',
    () {
      final definition = PipelineDefinition([
        PipelineStep(
          id: 'a',
          name: 'A',
          requestId: 'r',
          overrides: [
            {
              'target': {'kind': 'query', 'key': 'token'},
              'operation': 'set',
              'value': {'kind': 'literal', 'value': 'safe'},
            },
          ],
        ),
      ]);
      const draft = HttpRequestDraft(
        url: 'https://api.test?token={{MISSING}}&x=1',
      );
      final issues = const PipelinePreflight().validate(
        definition,
        availableRequestIds: {'r'},
        environmentKeys: {},
        requestDrafts: {'r': draft},
        environmentValues: {},
      );
      expect(issues, isEmpty);
    },
  );
  test('ignores inherited header values replaced by generated auth', () {
    final definition = PipelineDefinition([
      PipelineStep(id: 'a', name: 'A', requestId: 'r'),
    ]);
    const draft = HttpRequestDraft(
      url: 'https://api.test',
      auth: RequestAuth.bearer(token: 'actual'),
      headers: [KeyValue(key: 'Authorization', value: '{{UNUSED}}')],
    );
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
      requestDrafts: {'r': draft},
      environmentValues: {},
    );
    expect(issues, isEmpty);
  });
  test(
    'validates effective inherited inputs and recursive environment values',
    () {
      final definition = PipelineDefinition([
        PipelineStep(
          id: 'a',
          name: 'A',
          requestId: 'r',
          overrides: [
            {
              'target': {'kind': 'url'},
              'operation': 'set',
              'value': {'kind': 'template', 'text': '{{env.HOST}}'},
            },
            {
              'target': {'kind': 'header', 'key': 'authorization'},
              'operation': 'remove',
            },
          ],
        ),
      ]);
      const draft = HttpRequestDraft(
        url: '{{IGNORED}}',
        auth: RequestAuth.bearer(token: '{{IGNORED_AUTH}}'),
        headers: [KeyValue(key: 'X-Value', value: '{{HEADER}}')],
        body: RequestBody(type: BodyType.json, text: '{"key":"{{BODY}}"}'),
      );
      final issues = const PipelinePreflight().validate(
        definition,
        availableRequestIds: {'r'},
        environmentKeys: {'HOST', 'HEADER'},
        requestDrafts: {'r': draft},
        environmentValues: {'HOST': '{{NESTED}}', 'HEADER': 'value'},
      );
      expect(
        issues.map((issue) => issue.message),
        contains('Environment variable "NESTED" is not set.'),
      );
      expect(
        issues.map((issue) => issue.message),
        contains('Environment variable "BODY" is not set.'),
      );
      expect(issues.any((issue) => issue.message.contains('IGNORED')), isFalse);
    },
  );
}
