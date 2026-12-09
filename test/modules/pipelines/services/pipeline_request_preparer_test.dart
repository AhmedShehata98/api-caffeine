import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preparer.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';

class _Transport implements HttpRequestRepository {
  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) => throw UnimplementedError();
}

void main() {
  test(
    'query override suppresses unresolved inherited values before preparation',
    () {
      final preparer = PipelineRequestPreparer(
        HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
      );
      const draft = HttpRequestDraft(
        url: 'https://api.test/items?token={{MISSING}}&x=1#part',
      );
      const resolver = PipelineValueResolver(environment: {}, responses: {});
      final overrides = <Map<String, dynamic>>[
        {
          'target': {'kind': 'query', 'key': 'token'},
          'operation': 'set',
          'value': {'kind': 'literal', 'value': 'safe'},
        },
      ];
      final prepared = preparer
          .prepare(draft: draft, resolver: resolver, overrides: overrides)
          .valueOrNull!;
      expect(
        prepared.url.toString(),
        'https://api.test/items?x=1&token=safe#part',
      );
    },
  );
  test('URL override replaces unresolved inherited URL without expanding response data', () {
    final preparer = PipelineRequestPreparer(
      HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
    );
    const draft = HttpRequestDraft(
      url: '{{missing}}/items',
      auth: RequestAuth.apiKey(
        name: 'key',
        value: '{{token}}',
        location: ApiKeyLocation.query,
      ),
    );
    const resolver = PipelineValueResolver(
      environment: {'token': 'secret'},
      responses: {
        'first': {
          'body': {'url': 'https://api.test/{{data}}?old=1'},
        },
      },
    );
    final result = preparer.prepare(
      draft: draft,
      resolver: resolver,
      overrides: [
        {
          'target': {'kind': 'url'},
          'operation': 'set',
          'value': {
            'kind': 'reference',
            'source': 'step',
            'stepId': 'first',
            'path': ['body', 'url'],
          },
        },
        {
          'target': {'kind': 'query', 'key': 'old'},
          'operation': 'set',
          'value': {'kind': 'literal', 'value': 'new'},
        },
      ],
    );
    final prepared = result.valueOrNull!;
    expect(
      prepared.url.toString(),
      'https://api.test/%7B%7Bdata%7D%7D?old=new&key=secret',
    );
    expect(draft.url, '{{missing}}/items');
  });

  test(
    'body overrides do not inherit implicit content type from removed body',
    () {
      final preparer = PipelineRequestPreparer(
        HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
      );
      const draft = HttpRequestDraft(
        url: 'https://api.test/items',
        body: RequestBody(type: BodyType.json, text: '{"old":true}'),
      );
      const resolver = PipelineValueResolver(environment: {}, responses: {});
      final removed = preparer
          .prepare(
            draft: draft,
            resolver: resolver,
            overrides: [
              {
                'target': {'kind': 'body'},
                'operation': 'remove',
              },
            ],
          )
          .valueOrNull!;
      expect(removed.body, isNull);
      expect(
        removed.headers.keys.any((key) => key.toLowerCase() == 'content-type'),
        isFalse,
      );
      final replaced = preparer
          .prepare(
            draft: draft,
            resolver: resolver,
            overrides: [
              {
                'target': {'kind': 'body'},
                'operation': 'set',
                'value': {
                  'kind': 'literal',
                  'value': {'updated': true},
                },
              },
            ],
          )
          .valueOrNull!;
      expect(replaced.body, '{"updated":true}');
      expect(replaced.headers['Content-Type'], 'application/json');
    },
  );
}
