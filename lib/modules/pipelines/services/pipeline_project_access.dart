import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/collections.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Rechecks workspace access before dispatching each pipeline request.
class PipelineWorkspaceAccess {
  const PipelineWorkspaceAccess(
    this._pipelines,
    this._collections,
    this._requests,
  );

  final PipelineRepository _pipelines;
  final CollectionRepository _collections;
  final SavedRequestRepository _requests;

  Future<Result<List<SavedRequest>>> collectionRequests(
    String workspaceId,
    String collectionId,
  ) async {
    final collections = await _collections.list(workspaceId);
    if (collections case Err(:final failure)) return Result.failure(failure);
    if (!(collections.valueOrNull ?? []).any(
      (item) => item.id == collectionId && item.workspaceId == workspaceId,
    )) {
      return const Result.failure(
        ValidationFailure('Collection is missing or inaccessible.'),
      );
    }
    final requests = await _requests.listByCollections([collectionId]);
    if (requests case Err(:final failure)) return Result.failure(failure);
    return Result.success(
      requests.valueOrNull!
          .where((request) => request.collectionId == collectionId)
          .toList(),
    );
  }

  Future<Result<({Pipeline pipeline, Map<String, HttpRequestDraft> requests})>>
  snapshot(
    Pipeline pipeline, {
    bool requireCurrentRevision = false,
    String? requestId,
  }) async {
    final pipelines = await _pipelines.list(
      pipeline.workspaceId,
      pipelineId: pipeline.id,
    );
    if (pipelines case Err(:final failure)) return Result.failure(failure);
    final current = (pipelines as Success<List<Pipeline>>).value
        .where(
          (item) =>
              item.id == pipeline.id &&
              item.workspaceId == pipeline.workspaceId,
        )
        .firstOrNull;
    if (current == null) {
      return const Result.failure(
        ValidationFailure('Pipeline is missing or inaccessible.'),
      );
    }
    if (requireCurrentRevision && current.revision != pipeline.revision) {
      return const Result.failure(
        StorageFailure('Pipeline changed. Reload before running.'),
      );
    }

    final collections = await _collections.list(pipeline.workspaceId);
    if (collections case Err(:final failure)) return Result.failure(failure);
    final ids = {
      for (final item in (collections as Success<List<Collection>>).value)
        if (item.workspaceId == pipeline.workspaceId) item.id,
    };
    if (ids.isEmpty) {
      return Result.success((
        pipeline: current,
        requests: <String, HttpRequestDraft>{},
      ));
    }
    final requests = await _requests.listByCollections(
      ids.toList(),
      requestId: requestId,
    );
    if (requests case Err(:final failure)) return Result.failure(failure);
    return Result.success((
      pipeline: current,
      requests: <String, HttpRequestDraft>{
        for (final item in (requests as Success<List<SavedRequest>>).value)
          if (ids.contains(item.collectionId)) item.id: item.draft,
      },
    ));
  }

  Future<Result<void>> authorize(Pipeline pipeline, String requestId) async {
    final requests = await snapshot(pipeline, requestId: requestId);
    if (requests case Err(:final failure)) return Result.failure(failure);
    if (!(requests
            as Success<
              ({Pipeline pipeline, Map<String, HttpRequestDraft> requests})
            >)
        .value
        .requests
        .containsKey(requestId)) {
      return const Result.failure(
        ValidationFailure('Request is missing or inaccessible.'),
      );
    }
    return const Result.success(null);
  }
}
