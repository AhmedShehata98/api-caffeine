import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_secret_keys.dart';

void main() {
  test('propagates secret status through nested environment references', () {
    expect(
      pipelineSecretKeys(
        {
          'TOKEN': 'secret',
          'AUTH': 'Bearer {{TOKEN}}',
          'OTHER': '{{AUTH}}',
          'SAFE': 'ok',
        },
        {'TOKEN'},
      ),
      {'TOKEN', 'AUTH', 'OTHER'},
    );
  });
  test('tracks secret references through templates and nested JSON', () {
    const resolver = PipelineValueResolver(
      environment: {'TOKEN': 'secret'},
      secretEnvironmentKeys: {'TOKEN'},
      responses: {
        'login': {
          'body': {
            'secret': {'value': 'hidden'},
            'public': 'visible',
          },
        },
      },
      sensitiveResponsePaths: {
        'login': [
          ['body', 'secret', 'value'],
        ],
      },
    );
    final interpolated = resolver.resolveTracked({
      'kind': 'template',
      'text': 'Bearer {{env.TOKEN}}',
    }).valueOrNull!;
    expect(interpolated.value, 'Bearer secret');
    expect(interpolated.sensitive, isTrue);
    final ancestor = resolver.resolveTracked({
      'kind': 'reference',
      'source': 'step',
      'stepId': 'login',
      'path': ['body', 'secret'],
    }).valueOrNull!;
    expect(ancestor.sensitive, isTrue);
    final public = resolver.resolveTracked({
      'kind': 'reference',
      'source': 'step',
      'stepId': 'login',
      'path': ['body', 'public'],
    }).valueOrNull!;
    // A server can echo the marked value into another response field.
    expect(public.sensitive, isTrue);
    final nested = resolver.resolveTracked({
      'count': 1,
      'token': {
        'kind': 'reference',
        'source': 'env',
        'path': ['TOKEN'],
      },
    }).valueOrNull!;
    expect(nested.sensitive, isTrue);
  });
  test('taints body and text when a response header contains a secret', () {
    const resolver = PipelineValueResolver(
      environment: {},
      responses: {
        'login': {
          'headers': {'Set-Cookie': 'session=secret'},
          'body': {'echo': 'session=secret'},
          'text': '{"echo":"session=secret"}',
          'status': 200,
        },
      },
    );
    for (final path in [
      ['body', 'echo'],
      ['text'],
    ]) {
      expect(
        resolver
            .resolveTracked({
              'kind': 'reference',
              'source': 'step',
              'stepId': 'login',
              'path': path,
            })
            .valueOrNull!
            .sensitive,
        isTrue,
      );
    }
    expect(
      resolver
          .resolveTracked({
            'kind': 'reference',
            'source': 'step',
            'stepId': 'login',
            'path': ['status'],
          })
          .valueOrNull!
          .sensitive,
      isFalse,
    );
  });
  const resolver = PipelineValueResolver(
    environment: {'prefix': 'Bearer'},
    responses: {
      'login': {
        'body': {
          'token': r'{{env.injected}}',
          'count': 3,
          'nullable': null,
          'items': [1, 2],
        },
      },
    },
  );

  test('preserves typed JSON references in nested values', () {
    final value =
        resolver.resolve({
              'count': {
                'kind': 'reference',
                'source': 'step',
                'stepId': 'login',
                'path': ['body', 'count'],
              },
              'nullable': {
                'kind': 'reference',
                'source': 'step',
                'stepId': 'login',
                'path': ['body', 'nullable'],
              },
              'items': {
                'kind': 'reference',
                'source': 'step',
                'stepId': 'login',
                'path': ['body', 'items'],
              },
            }).valueOrNull
            as Map<String, dynamic>;
    expect(value, {
      'count': 3,
      'nullable': null,
      'items': [1, 2],
    });
  });

  test('interpolates primitives without evaluating returned data', () {
    final value = resolver.resolve({
      'kind': 'template',
      'text': '{{prefix}} {{steps.login.response.body.token}}',
    });
    expect(value.valueOrNull, r'Bearer {{env.injected}}');
  });

  test('missing paths and object interpolation fail explicitly', () {
    expect(
      resolver.resolve({
        'kind': 'reference',
        'source': 'step',
        'stepId': 'login',
        'path': ['body', 'missing'],
      }).failureOrNull,
      isNotNull,
    );
    expect(
      resolver.resolve({
        'kind': 'template',
        'text': '{{steps.login.response.body.items}}',
      }).failureOrNull,
      isNotNull,
    );
  });

  test('literal values are not interpreted as expressions', () {
    expect(
      resolver.resolve({
        'kind': 'literal',
        'value': '{{env.missing}}',
      }).valueOrNull,
      '{{env.missing}}',
    );
  });
}
