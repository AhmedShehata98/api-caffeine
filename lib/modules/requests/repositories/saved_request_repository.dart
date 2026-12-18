import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/saved_request.dart';

abstract interface class SavedRequestRepository {
  Future<Result<List<SavedRequest>>> listByCollections(
    List<String> collectionIds, {
    String? requestId,
  });

  Future<Result<SavedRequest>> create({
    required String collectionId,
    required String name,
    required int position,
    required HttpRequestDraft draft,
  });

  /// With [expectedVersion] the save only applies when nobody changed the
  /// request since; otherwise it fails with `ConflictFailure`.
  Future<Result<SavedRequest>> update(
    String id, {
    required String name,
    required HttpRequestDraft draft,
    int? expectedVersion,
  });

  Future<Result<SavedRequest>> rename(String id, String name);

  Future<Result<void>> delete(String id);
}
