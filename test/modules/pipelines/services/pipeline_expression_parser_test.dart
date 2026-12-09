import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_reference_resolver.dart';

void main() {
  const parser = PipelineExpressionParser();

  test('parses stable step IDs and typed JSON paths', () {
    final reference = parser.parse(
      r'{{steps.step-123.response.body["unusual.key"][0]["quoted\"key"]}}',
    );
    expect(reference.stepId, 'step-123');
    expect(reference.responseField, 'body');
    expect(reference.path, ['unusual.key', 0, 'quoted"key']);
  });

  test('parses environment keys including bracketed names', () {
    expect(parser.parse('{{env.BASE_URL}}').environmentKey, 'BASE_URL');
    expect(parser.parse(r'{{env["base.url"]}}').environmentKey, 'base.url');
  });

  test('rejects malformed or unsafe references', () {
    for (final input in [
      '{{steps.login.response.body[-1]}}',
      '{{steps.login.response.body[0}}',
      '{{steps.login.response.body.constructor}}',
      '{{steps.login.response.status.code}}',
      '{{steps.login.response.body.run()}}',
      '{{env.name.extra}}',
      '{{steps..response.body}}',
      'steps.login.response.body',
    ]) {
      expect(() => parser.parse(input), throwsFormatException, reason: input);
    }
  });

  test('resolution distinguishes missing paths from JSON null', () {
    const resolver = PipelineReferenceResolver();
    final responses = <String, Map<String, Object?>>{
      'login': {
        'body': {
          'items': [null, 42],
        },
      },
    };
    final nullResult = resolver.resolve(
      parser.parse('{{steps.login.response.body.items[0]}}'),
      environment: {},
      responses: responses,
    );
    final missingResult = resolver.resolve(
      parser.parse('{{steps.login.response.body.items[2]}}'),
      environment: {},
      responses: responses,
    );
    expect(nullResult.found, isTrue);
    expect(nullResult.value, isNull);
    expect(missingResult.found, isFalse);
    expect(
      resolver
          .resolve(
            parser.parse('{{steps.login.response.body.items[1]}}'),
            environment: {},
            responses: responses,
          )
          .value,
      42,
    );
  });

  test('response header names resolve case-insensitively', () {
    const resolver = PipelineReferenceResolver();
    final value = resolver.resolve(
      parser.parse(r'{{steps.login.response.headers["X-TOKEN"][0]}}'),
      environment: {},
      responses: {
        'login': {
          'headers': {
            'x-token': ['value'],
          },
        },
      },
    );
    expect(value.found, isTrue);
    expect(value.value, 'value');
  });
}
