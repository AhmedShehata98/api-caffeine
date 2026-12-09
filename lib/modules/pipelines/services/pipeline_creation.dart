import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_duplicator.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Builds an ordered definition from the current workspace's saved requests.
class PipelineCreation {
  PipelineCreation() : _ids = PipelineDuplicator();
  final PipelineDuplicator _ids;

  Result<Map<String, dynamic>> fromRequests(
    List<String> requestIds,
    List<SavedRequest> available,
  ) {
    final requests = {for (final request in available) request.id: request};
    final steps = <PipelineStep>[];
    for (final id in requestIds) {
      final request = requests[id];
      if (request == null) {
        return const Result.failure(
          ValidationFailure('A selected request is missing or inaccessible.'),
        );
      }
      steps.add(
        PipelineStep(
          id: _ids.newStepId(),
          name: request.name,
          requestId: request.id,
        ),
      );
    }
    return Result.success(PipelineDefinition(steps).toJson());
  }
}
