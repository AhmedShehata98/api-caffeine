import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';

abstract interface class PipelineRepository {
  Future<Result<List<Pipeline>>> list(String workspaceId, {String? pipelineId});

  Future<Result<Pipeline>> create({
    required String workspaceId,
    required String name,
    Map<String, dynamic>? definition,
  });

  Future<Result<Pipeline>> save({
    required Pipeline pipeline,
    required String name,
    required Map<String, dynamic> definition,
  });

  Future<Result<void>> delete({
    required String workspaceId,
    required String id,
  });
}
