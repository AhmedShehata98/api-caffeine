import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/repositories/pipeline_repository.dart';

class PipelineRepositoryImpl implements PipelineRepository {
  PipelineRepositoryImpl(this._client);

  final SupabaseClient _client;

  @override
  Future<Result<List<Pipeline>>> list(
    String workspaceId, {
    String? pipelineId,
  }) async {
    try {
      final query = _client
          .from('pipelines')
          .select()
          .eq('workspace_id', workspaceId);
      final rows =
          await (pipelineId == null ? query : query.eq('id', pipelineId))
              .order('created_at')
              .order('id');
      return Result.success(rows.map(Pipeline.fromRow).toList());
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Pipeline>> create({
    required String workspaceId,
    required String name,
    Map<String, dynamic>? definition,
  }) async {
    final valid = validateName(name, label: 'Pipeline name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    try {
      final row = await _client
          .from('pipelines')
          .insert({
            'workspace_id': workspaceId,
            'name': valid.name!,
            'definition': ?definition,
          })
          .select()
          .single();
      return Result.success(Pipeline.fromRow(row));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Pipeline>> save({
    required Pipeline pipeline,
    required String name,
    required Map<String, dynamic> definition,
  }) async {
    final valid = validateName(name, label: 'Pipeline name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    if (pipeline.formatVersion != 1) {
      return const Result.failure(
        ValidationFailure('Unsupported pipeline format.'),
      );
    }
    try {
      final row = await _client
          .from('pipelines')
          .update({
            'name': valid.name!,
            'definition': definition,
            'revision': pipeline.revision + 1,
          })
          .eq('workspace_id', pipeline.workspaceId)
          .eq('id', pipeline.id)
          .eq('revision', pipeline.revision)
          .select()
          .maybeSingle();
      if (row == null) {
        return const Result.failure(
          StorageFailure(
            'Pipeline changed or is no longer accessible. Reload before saving.',
          ),
        );
      }
      return Result.success(Pipeline.fromRow(row));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<void>> delete({
    required String workspaceId,
    required String id,
  }) async {
    try {
      await _client
          .from('pipelines')
          .delete()
          .eq('workspace_id', workspaceId)
          .eq('id', id);
      return const Result.success(null);
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }
}
