import 'dart:async';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_workspace_access.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Loads committed workspace data before handing a snapshot to the runner.
class PipelineExecutionService {
  const PipelineExecutionService(
    this._access,
    this._environments,
    this._runner,
  );
  final PipelineWorkspaceAccess _access;
  final EnvironmentService _environments;
  final PipelineRunner _runner;

  Future<Result<PipelineRunResult>> run({
    required Pipeline pipeline,
    required String? environmentId,
    required bool productionConfirmed,
    required Duration defaultTimeout,
    required CancelSignal cancellation,
    void Function(PipelineStepResult result)? onStep,
  }) async {
    if (cancellation.isCancelled) {
      return const Result.failure(NetworkFailure('Pipeline cancelled.'));
    }
    final snapshot = await _wait(
      _access.snapshot(pipeline, requireCurrentRevision: true),
      cancellation,
    );
    if (snapshot == null) {
      return const Result.failure(NetworkFailure('Pipeline cancelled.'));
    }
    if (snapshot case Err(:final failure)) return Result.failure(failure);
    final committed =
        (snapshot
                as Success<
                  ({Pipeline pipeline, Map<String, HttpRequestDraft> requests})
                >)
            .value;

    Environment? environment;
    if (environmentId != null) {
      final environments = await _wait(
        _environments.list(pipeline.workspaceId),
        cancellation,
      );
      if (environments == null) {
        return const Result.failure(NetworkFailure('Pipeline cancelled.'));
      }
      if (environments case Err(:final failure)) return Result.failure(failure);
      environment = (environments as Success<List<Environment>>).value
          .where(
            (item) =>
                item.id == environmentId &&
                item.workspaceId == committed.pipeline.workspaceId,
          )
          .firstOrNull;
      if (environment == null) {
        return const Result.failure(
          ValidationFailure('Environment is missing or inaccessible.'),
        );
      }
      if (environment.isProduction && !productionConfirmed) {
        return const Result.failure(
          ValidationFailure(
            'Confirm the production environment before running.',
          ),
        );
      }
    }
    if (cancellation.isCancelled) {
      return const Result.failure(NetworkFailure('Pipeline cancelled.'));
    }
    return _runner.run(
      pipeline: committed.pipeline,
      requestDrafts: committed.requests,
      environment: environment?.values ?? const {},
      secretEnvironmentKeys: {
        if (environment != null)
          for (final variable in environment.variables)
            if (variable.enabled &&
                variable.secret &&
                !variable.missingOnDevice &&
                variable.key.trim().isNotEmpty)
              variable.key.trim(),
      },
      defaultTimeout: defaultTimeout,
      cancellation: cancellation,
      authorize: (id) => _access.authorize(committed.pipeline, id),
      onStep: onStep,
    );
  }

  Future<Result<T>?> _wait<T>(
    Future<Result<T>> operation,
    CancelSignal cancellation,
  ) async {
    if (cancellation.isCancelled) return null;
    final cancelled = Completer<Result<T>?>();
    final stop = cancellation.listen(() => cancelled.complete(null));
    try {
      return await Future.any<Result<T>?>([operation, cancelled.future]);
    } finally {
      stop();
    }
  }
}
