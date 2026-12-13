import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';

void main() {
  Pipeline pipeline(Map<String, dynamic> definition, {int version = 1}) =>
      Pipeline(
        id: 'p',
        workspaceId: 'w',
        name: 'Flow',
        formatVersion: version,
        revision: 1,
        definition: definition,
      );

  test('step definition round trips and rejects unsupported versions', () {
    final json = <String, dynamic>{
      'steps': [
        {
          'id': 'a',
          'name': 'Login',
          'requestId': 'r',
          'kind': 'http_request',
          'enabled': true,
          'overrides': <Object>[],
          'assertions': <Object>[],
        },
      ],
    };
    expect(PipelineDefinition.fromPipeline(pipeline(json)).toJson(), json);
    expect(
      () => PipelineDefinition.fromPipeline(pipeline(json, version: 2)),
      throwsFormatException,
    );
    expect(
      () => PipelineDefinition.fromPipeline(pipeline({'steps': 'invalid'})),
      throwsFormatException,
    );
  });

  test('preflight detects unavailable requests and invalid dependencies', () {
    final definition = PipelineDefinition([
      PipelineStep(id: 'a', name: 'Login', requestId: 'r1', enabled: false),
      PipelineStep(id: 'b', name: 'Order', requestId: 'missing', timeoutMs: 10),
      PipelineStep(id: 'c', name: 'Receipt', requestId: 'r2'),
    ]);
    const parser = PipelineExpressionParser();
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r1', 'r2'},
      environmentKeys: {},
      referencesByStep: {
        'b': [
          parser.parse('{{steps.a.response.body.token}}'),
          parser.parse('{{steps.c.response.status}}'),
          parser.parse('{{env.TOKEN}}'),
        ],
        'c': [parser.parse('{{steps.b.response.status}}')],
      },
    );
    expect(issues, hasLength(5));
    expect(issues.every((issue) => issue.stepId == 'b'), isTrue);
    expect(issues.first.target, PipelinePreflightTarget.request);
    expect(issues[1].target, PipelinePreflightTarget.timeout);
  });

  test(
    'checks exact bracket keys and identifies nested missing device secrets',
    () {
      final definition = PipelineDefinition([
        PipelineStep(
          id: 'one',
          name: 'Send',
          requestId: 'r',
          overrides: const [
            {
              'target': {'kind': 'header', 'key': 'X-Session'},
              'operation': 'set',
              'value': {'kind': 'template', 'text': '{{env["session key"]}}'},
            },
          ],
        ),
      ]);
      List<PipelinePreflightIssue> check(Map<String, String> values) =>
          const PipelinePreflight().validate(
            definition,
            availableRequestIds: {'r'},
            environmentKeys: values.keys.toSet(),
            environmentValues: values,
            missingDeviceSecrets: {'TOKEN'},
          );
      expect(
        check({}).single.message,
        'Environment variable "session key" is not set.',
      );
      final issue = check({'session key': 'Bearer {{TOKEN}}'}).single;
      expect(issue.message, 'Set environment secret "TOKEN" on this device.');
      expect(issue.target, PipelinePreflightTarget.header);
      expect(
        check({'session key': 'Bearer {{TOKEN}}', 'TOKEN': 'local'}),
        isEmpty,
      );
    },
  );

  test(
    'checks resolved URL overrides before dispatch without revealing values',
    () {
      List<PipelinePreflightIssue> check(
        String template,
        Map<String, String> values,
      ) => const PipelinePreflight().validate(
        PipelineDefinition([
          PipelineStep(id: 'login', name: 'Login', requestId: 'r'),
          PipelineStep(
            id: 'next',
            name: 'Next',
            requestId: 'r',
            overrides: [
              {
                'target': {'kind': 'url'},
                'operation': 'set',
                'value': {'kind': 'template', 'text': template},
              },
            ],
          ),
        ]),
        availableRequestIds: {'r'},
        environmentKeys: values.keys.toSet(),
        environmentValues: values,
      );
      const url = '{{env.BASE}}/users';
      final issue = check(url, {
        'BASE': '{{HOST}}',
        'HOST': 'ftp://private.test',
      }).single;
      expect(issue.message, 'The resolved URL override is invalid.');
      expect(issue.stepId, 'next');
      expect(issue.target, PipelinePreflightTarget.url);
      expect(
        check(url, {}).single.message,
        'Environment variable "BASE" is not set.',
      );
      expect(check(url, {'BASE': 'https://example.test'}), isEmpty);
      expect(check('{{steps.login.response.body.redirect}}', {}), isEmpty);
    },
  );

  test('all-disabled definitions cannot run', () {
    final issues = const PipelinePreflight().validate(
      PipelineDefinition([
        PipelineStep(id: 'a', name: 'A', requestId: 'r', enabled: false),
      ]),
      availableRequestIds: {},
      environmentKeys: {},
      referencesByStep: {},
    );
    expect(issues.single.message, 'Add or enable a step.');
  });

  test('locates binding errors within their override sections', () {
    final definition = PipelineDefinition([
      PipelineStep(
        id: 'one',
        name: 'One',
        requestId: 'r',
        overrides: const [
          {
            'target': {'kind': 'query', 'key': 'page'},
            'operation': 'set',
            'value': {'kind': 'template', 'text': '{{env.MISSING}}'},
          },
          {
            'target': {'kind': 'header', 'key': 'X-Value'},
            'operation': 'set',
            'value': {
              'kind': 'template',
              'text': '{{steps.later.response.status}}',
            },
          },
          {
            'target': {'kind': 'url'},
            'operation': 'set',
            'value': {'kind': 'template', 'text': '{{env.BROKEN'},
          },
        ],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
    );
    expect(
      issues
          .singleWhere(
            (issue) => issue.message == 'Invalid binding expression.',
          )
          .target,
      PipelinePreflightTarget.url,
    );
    expect(
      issues.singleWhere((issue) => issue.message.contains('MISSING')).target,
      PipelinePreflightTarget.query,
    );
    expect(
      issues
          .singleWhere((issue) => issue.message.startsWith('Binding source'))
          .target,
      PipelinePreflightTarget.header,
    );
  });

  test('invalid override targets and operations block preflight', () {
    final definition = PipelineDefinition([
      PipelineStep(
        id: 'a',
        name: 'A',
        requestId: 'r',
        overrides: [
          {
            'target': {'kind': 'url'},
            'operation': 'remove',
          },
          {
            'target': {'kind': 'header', 'key': 'Bad Header'},
            'operation': 'set',
            'value': 'x',
          },
          {
            'target': {'kind': 'query', 'key': 'a'},
            'operation': 'remove',
            'value': 'x',
          },
          {
            'target': {'kind': 'unsupported'},
            'operation': 'set',
            'value': 'x',
          },
        ],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
    );
    expect(
      issues.where((issue) => issue.message == 'Invalid request override.'),
      hasLength(4),
    );
    final targets = issues
        .where((issue) => issue.message == 'Invalid request override.')
        .map((issue) => issue.target)
        .toList();
    expect(targets, [
      PipelinePreflightTarget.url,
      PipelinePreflightTarget.header,
      PipelinePreflightTarget.query,
      null,
    ]);
  });

  test('validates enabled assertion operands and permits JSON null', () {
    final definition = PipelineDefinition([
      PipelineStep(
        id: 'a',
        name: 'A',
        requestId: 'r',
        assertions: [
          {
            'id': 'one',
            'source': 'status',
            'operator': 'in_range',
            'expected': {'min': 200, 'max': 299},
          },
          {
            'id': 'two',
            'source': 'body',
            'operator': 'equals',
            'path': r'$.value',
            'expected': null,
          },
          {
            'id': 'three',
            'source': 'status',
            'operator': 'in_range',
            'expected': {'min': 400, 'max': 200},
          },
          {
            'id': 'four',
            'source': 'body',
            'operator': 'equals',
            'path': r'$.value',
          },
          {'id': 'five', 'enabled': false},
        ],
      ),
    ]);
    final issues = const PipelinePreflight().validate(
      definition,
      availableRequestIds: {'r'},
      environmentKeys: {},
    );
    expect(issues.map((issue) => issue.message), [
      'Invalid assertion.',
      'Invalid assertion.',
    ]);
    expect(
      issues.every(
        (issue) => issue.target == PipelinePreflightTarget.assertions,
      ),
      isTrue,
    );
  });
}
