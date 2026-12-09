import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_summary.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';

void main() {
  const summaries = PipelineAssertionSummaries();
  final step = PipelineStep(
    id: 's',
    name: 'S',
    requestId: 'r',
    assertions: const [
      {'id': 'body', 'source': 'body'},
    ],
  );
  const results = [
    PipelineAssertionResult(
      id: null,
      status: PipelineAssertionStatus.failed,
      expected: {'min': 200, 'max': 299},
      actual: 401,
    ),
    PipelineAssertionResult(
      id: 'body',
      status: PipelineAssertionStatus.failed,
      expected: 'secret',
      actual: {'token': 'secret'},
    ),
  ];
  test('only publishes safe status values and never raw body values', () {
    final safe = summaries.build(
      step: step,
      results: results,
      sensitiveInputs: false,
      secretValues: {},
    );
    expect(safe.first.expected, '200–299');
    expect(safe.first.actual, '401');
    expect(safe.last.isStatus, isFalse);
    expect(safe.last.expected, isNull);
    expect(safe.last.actual, isNull);
    expect(safe.last.status, PipelineAssertionStatus.failed);
  });
  test('hides sensitive and known-secret status values and limits output', () {
    final secret = summaries.build(
      step: step,
      results: results,
      sensitiveInputs: false,
      secretValues: {'401'},
    );
    expect(secret.first.actual, isNull);
    final tainted = summaries.build(
      step: step,
      results: results,
      sensitiveInputs: true,
      secretValues: {},
    );
    expect(tainted.first.expected, isNull);
    expect(tainted.first.actual, isNull);
    final marked = PipelineStep(
      id: 's',
      name: 'S',
      requestId: 'r',
      sensitivePaths: const [
        ['status'],
      ],
    );
    expect(
      summaries
          .build(
            step: marked,
            results: results,
            sensitiveInputs: false,
            secretValues: {},
          )
          .first
          .actual,
      isNull,
    );
    expect(
      summaries.build(
        step: step,
        results: List.filled(150, results.first),
        sensitiveInputs: false,
        secretValues: {},
      ),
      hasLength(100),
    );
  });
  test('uses only the redacted preview for JSON scalar diagnostics', () {
    final step = PipelineStep(
      id: 's',
      name: 'S',
      requestId: 'r',
      assertions: const [
        {
          'id': 'safe',
          'source': 'body',
          'path': r'$.count',
          'operator': 'equals',
          'expected': 7,
        },
        {
          'id': 'marked',
          'source': 'body',
          'path': r'$.custom',
          'operator': 'equals',
          'expected': 'private',
        },
        {
          'id': 'echo',
          'source': 'body',
          'path': r'$.copy',
          'operator': 'equals',
          'expected': 'private',
        },
        {
          'id': 'failure',
          'source': 'body',
          'path': r'$.count',
          'operator': 'equals',
          'expected': 9,
        },
      ],
      sensitivePaths: const [
        ['body', 'custom'],
      ],
    );
    const body = '{"count":7,"custom":"private","copy":"private"}';
    final evaluated = const PipelineAssertions().evaluate(
      assertions: step.assertions,
      statusCode: 200,
      body: body,
      validUtf8: true,
    );
    final preview = const PipelineResponseRedactor().redact(
      body: body,
      validUtf8: true,
      sensitive: false,
      sensitivePaths: step.sensitivePaths,
      secretValues: {},
      maxBytes: 1024,
    );
    final safe = summaries.build(
      step: step,
      results: evaluated,
      sensitiveInputs: false,
      secretValues: {},
      preview: preview,
    );
    expect(safe[1].expected, '7');
    expect(safe[1].actual, '7');
    expect(safe[2].actual, '"[redacted]"');
    expect(safe[3].expected, '"[redacted]"');
    expect(safe[3].actual, '"[redacted]"');
    expect(safe[4].expected, isNull);
    expect(safe[4].actual, '7');
    final truncated = summaries.build(
      step: step,
      results: evaluated,
      sensitiveInputs: false,
      secretValues: {},
      preview: const PipelineResponsePreview('{"count":7}', truncated: true),
    );
    expect(truncated[1].actual, isNull);
  });
  test('does not display a different value after preview key redaction', () {
    final step = PipelineStep(
      id: 's',
      name: 'S',
      requestId: 'r',
      assertions: const [
        {
          'id': 'a',
          'source': 'body',
          'path': r'$.item',
          'operator': 'equals',
          'expected': 'private',
        },
      ],
    );
    const raw = '{"item":"private"}';
    final evaluated = const PipelineAssertions().evaluate(
      assertions: step.assertions,
      statusCode: 200,
      body: raw,
      validUtf8: true,
    );
    final safe = summaries.build(
      step: step,
      results: evaluated,
      sensitiveInputs: false,
      secretValues: {},
      preview: const PipelineResponsePreview(
        '{"item":"other"}',
        truncated: false,
      ),
    );
    expect(safe.last.actual, '"[redacted]"');
    expect(safe.last.expected, '"[redacted]"');
  });
}
