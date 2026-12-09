import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_overrides.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

void main() {
  final request = PreparedRequest(
    method: 'POST',
    url: Uri.parse('https://api.test/a?x=1&tag=old&x=2&tag=last#frag'),
    headers: const {'Authorization': 'Basic old'},
  );
  const resolver = PipelineValueResolver(
    environment: {},
    responses: {
      'login': {
        'body': {'token': 'secret', 'count': 2},
      },
    },
  );

  test('overrides auth and repeated query keys without mutating original', () {
    final result = const PipelineRequestOverrides()
        .apply(
          request: request,
          bodyType: BodyType.json,
          resolver: resolver,
          overrides: [
            {
              'target': {'kind': 'header', 'key': 'authorization'},
              'operation': 'set',
              'value': {
                'kind': 'template',
                'text': 'Bearer {{steps.login.response.body.token}}',
              },
            },
            {
              'target': {'kind': 'query', 'key': 'tag'},
              'operation': 'set',
              'value': {
                'kind': 'literal',
                'value': ['new one', 'new/two'],
              },
            },
            {
              'target': {'kind': 'body'},
              'operation': 'set',
              'value': {
                'count': {
                  'kind': 'reference',
                  'source': 'step',
                  'stepId': 'login',
                  'path': ['body', 'count'],
                },
              },
            },
          ],
        )
        .valueOrNull!;
    expect(result.headers['authorization'], 'Bearer secret');
    expect(result.headers['Authorization'], isNull);
    expect(result.headers['Content-Type'], 'application/json');
    expect(
      result.url.toString(),
      'https://api.test/a?x=1&tag=new+one&tag=new%2Ftwo&x=2#frag',
    );
    expect(result.body, '{"count":2}');
    expect(request.headers['Authorization'], 'Basic old');
    expect(request.body, isNull);
  });

  test('URL override precedes query override and removal clears query', () {
    final result = const PipelineRequestOverrides()
        .apply(
          request: request,
          bodyType: BodyType.none,
          resolver: resolver,
          overrides: [
            {
              'target': {'kind': 'query', 'key': 'only'},
              'operation': 'remove',
            },
            {
              'target': {'kind': 'url'},
              'operation': 'set',
              'value': {
                'kind': 'literal',
                'value': 'https://new.test/?only=1#frag',
              },
            },
          ],
        )
        .valueOrNull!;
    expect(result.url.toString(), 'https://new.test/#frag');
  });

  test(
    'rejects unsafe headers, unsupported body conversion and missing bindings',
    () {
      for (final override in [
        {
          'target': {'kind': 'header', 'key': 'X-Bad'},
          'operation': 'set',
          'value': {'kind': 'literal', 'value': 'a\r\nb'},
        },
        {
          'target': {'kind': 'body'},
          'operation': 'set',
          'value': {'kind': 'literal', 'value': 'x'},
        },
        {
          'target': {'kind': 'header', 'key': 'X-Test'},
          'operation': 'set',
          'value': {'kind': 'template', 'text': '{{env.MISSING}}'},
        },
      ]) {
        expect(
          const PipelineRequestOverrides()
              .apply(
                request: request,
                bodyType: BodyType.formData,
                resolver: resolver,
                overrides: [override],
              )
              .failureOrNull,
          isNotNull,
        );
      }
    },
  );
}
