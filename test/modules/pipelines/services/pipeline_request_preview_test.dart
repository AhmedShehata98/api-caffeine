import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preview.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';

class _Transport implements HttpRequestRepository {
  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) => throw StateError('Preview must not send requests');
}

void main() {
  final preview = PipelineRequestPreview(
    HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
  );
  test('prepares effective overrides without sending', () {
    final step = PipelineStep(
      id: 's',
      name: 'Send',
      requestId: 'r',
      overrides: const [
        {
          'target': {'kind': 'query', 'key': 'page'},
          'operation': 'set',
          'value': {'kind': 'literal', 'value': '2'},
        },
        {
          'target': {'kind': 'body'},
          'operation': 'remove',
        },
      ],
    );
    final result = preview.build(
      step: step,
      draft: const HttpRequestDraft(
        method: HttpMethod.post,
        url: 'https://api.test/v1?page=1',
        body: RequestBody(type: BodyType.json, text: '{"x":1}'),
      ),
      environment: {},
      secretKeys: {},
    )!;
    expect(result.method, 'POST');
    expect(result.queryNames, ['page']);
    expect(result.hasBody, isFalse);
  });
  test('expands bracket keys with spaces before preparing a URL', () {
    final step = PipelineStep(
      id: 's',
      name: 'Send',
      requestId: 'r',
      overrides: const [
        {
          'target': {'kind': 'url'},
          'operation': 'set',
          'value': {'kind': 'template', 'text': '{{env["base url"]}}/users'},
        },
      ],
    );
    final details = preview.build(
      step: step,
      draft: const HttpRequestDraft(url: 'https://original.test'),
      environment: {'base url': 'https://{{HOST}}', 'HOST': 'api.test'},
      secretKeys: {},
    );
    expect(details?.destination, 'https://api.test/[path hidden]');
  });

  test('hides secrets and refuses unavailable bindings', () {
    final step = PipelineStep(id: 's', name: 'Send', requestId: 'r');
    final result = preview.build(
      step: step,
      draft: const HttpRequestDraft(
        url: 'https://api.test/',
        headers: [KeyValue(key: 'X-Key', value: '{{ALIAS}}')],
      ),
      environment: {'ALIAS': '{{TOKEN}}', 'TOKEN': 'private'},
      secretKeys: {'TOKEN'},
    )!;
    expect(result.destination, '[destination hidden]');
    expect(result.headerNames, ['[names hidden]']);
    expect(result.bodyPreview, isNull);
    expect(
      preview.build(
        step: step,
        draft: const HttpRequestDraft(url: '{{MISSING}}'),
        environment: {},
        secretKeys: {},
      ),
      isNull,
    );
    final responseBinding = PipelineStep(
      id: 's',
      name: 'Send',
      requestId: 'r',
      overrides: const [
        {
          'target': {'kind': 'header', 'key': 'X-Id'},
          'operation': 'set',
          'value': {
            'kind': 'template',
            'text': '{{steps.first.response.body.id}}',
          },
        },
      ],
    );
    expect(
      preview.build(
        step: responseBinding,
        draft: const HttpRequestDraft(url: 'https://api.test'),
        environment: {},
        secretKeys: {},
      ),
      isNull,
    );
  });
}
