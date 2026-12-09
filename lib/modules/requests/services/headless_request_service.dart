import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/http_response_result.dart';
import 'package:api_caffeine/modules/requests/models/prepared_request.dart';
import 'package:api_caffeine/modules/requests/models/schema_test_result.dart';
import 'package:api_caffeine/modules/requests/repositories/http_request_repository.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';
import 'package:api_caffeine/modules/requests/services/send_request_service.dart';

/// Request execution without editor state or response formatting.
class HeadlessRequestService {
  HeadlessRequestService(this._repository, this._schemaWorker);

  final HttpRequestRepository _repository;
  final ResponseSchemaWorker _schemaWorker;

  Result<PreparedRequest> prepare(
    HttpRequestDraft draft,
    Map<String, String> environment, {
    String? resolvedUrl,
  }) => SendRequestService(
    _repository,
    resolver: VariableResolver(environment),
  ).prepare(draft, resolvedUrl: resolvedUrl);

  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    required int maxResponseBytes,
  }) => _repository.send(request, signal, maxResponseBytes: maxResponseBytes);

  Future<SchemaTestResult?> validateSchema(
    HttpRequestDraft draft,
    HttpResponseResult response,
    CancelSignal signal,
  ) => _schemaWorker.validate(draft, response, signal);
}
