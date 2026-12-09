import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';

class _Transport implements HttpRequestRepository {
  int? limit;

  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) async {
    limit = maxResponseBytes;
    return const Result.success(
      HttpResponseResult(
        statusCode: 200,
        headers: {},
        body: '{"id":1}',
        duration: Duration.zero,
        sizeBytes: 8,
      ),
    );
  }
}

void main() {
  test(
    'prepares a snapshot, sends with a limit, and validates schema',
    () async {
      final transport = _Transport();
      final service = HeadlessRequestService(transport, ResponseSchemaWorker());
      const draft = HttpRequestDraft(
        url: '{{host}}/items',
        auth: RequestAuth.bearer(token: '{{token}}'),
        responseSchemaEnabled: true,
        responseSchemaSource: '{"type":"object","required":["id"]}',
      );
      final prepared = service.prepare(draft, {
        'host': 'https://api.test',
        'token': 'secret',
      }).valueOrNull!;
      expect(prepared.url.toString(), 'https://api.test/items');
      expect(prepared.headers['Authorization'], 'Bearer secret');
      expect(draft.url, '{{host}}/items');
      final signal = CancelSignal();
      final response = (await service.send(
        prepared,
        signal,
        maxResponseBytes: 100,
      )).valueOrNull!;
      expect(transport.limit, 100);
      final schema = await service.validateSchema(draft, response, signal);
      expect(schema!.status, SchemaTestStatus.passed);
    },
  );
}
