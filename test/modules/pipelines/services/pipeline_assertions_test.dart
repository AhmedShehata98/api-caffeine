import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';

void main() {
  const assertions = PipelineAssertions();

  test('default 2xx rule and explicit non-2xx assertion', () {
    final defaultResult = assertions.evaluate(
      assertions: [],
      statusCode: 404,
      body: '',
      validUtf8: true,
    );
    expect(defaultResult.single.status, PipelineAssertionStatus.failed);
    final explicit = assertions.evaluate(
      assertions: [
        {
          'id': 'status',
          'source': 'status',
          'operator': 'equals',
          'expected': 404,
        },
      ],
      statusCode: 404,
      body: '',
      validUtf8: true,
    );
    expect(explicit.single.status, PipelineAssertionStatus.passed);
  });

  test('JSON paths distinguish null, missing and typed equality', () {
    final results = assertions.evaluate(
      assertions: [
        {
          'id': 'null',
          'source': 'body',
          'operator': 'equals',
          'path': r'$.items[0]',
          'expected': null,
        },
        {
          'id': 'exists',
          'source': 'body',
          'operator': 'exists',
          'path': r'$.items[0]',
        },
        {
          'id': 'missing',
          'source': 'body',
          'operator': 'exists',
          'path': r'$.items[2]',
        },
        {
          'id': 'type',
          'source': 'body',
          'operator': 'equals',
          'path': r'$.items[1]',
          'expected': '1',
        },
      ],
      statusCode: 200,
      body: '{"items":[null,1]}',
      validUtf8: true,
    );
    expect(results.map((result) => result.status), [
      PipelineAssertionStatus.passed,
      PipelineAssertionStatus.passed,
      PipelineAssertionStatus.passed,
      PipelineAssertionStatus.missingValue,
      PipelineAssertionStatus.failed,
    ]);
  });

  test('invalid JSON and unsupported path are reported', () {
    final result = assertions.evaluate(
      assertions: [
        {'id': 'a', 'source': 'body', 'operator': 'exists', 'path': r'$.a'},
        {'id': 'b', 'source': 'body', 'operator': 'exists', 'path': r'$..a'},
      ],
      statusCode: 200,
      body: '{broken',
      validUtf8: true,
    );
    expect(result[1].status, PipelineAssertionStatus.invalidResponse);
    expect(result[2].status, PipelineAssertionStatus.invalidAssertion);
  });
}
