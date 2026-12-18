import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/models/collection.dart';
import 'package:api_caffeine/modules/collections/repositories/collection_repository.dart';

class CollectionRepositoryImpl implements CollectionRepository {
  CollectionRepositoryImpl(this._client);

  final SupabaseClient _client;

  @override
  Future<Result<List<Collection>>> list(String projectId) async {
    try {
      final rows = await _client
          .from('collections')
          .select()
          .eq('project_id', projectId)
          .order('position')
          .order('created_at');
      return Result.success(rows.map(Collection.fromJson).toList());
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Collection>> create({
    required String projectId,
    required String name,
    required int position,
  }) async {
    try {
      final row = await _client
          .from('collections')
          .insert({
            'project_id': projectId,
            'name': name,
            'position': position,
          })
          .select()
          .single();
      return Result.success(Collection.fromJson(row));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Collection>> rename(
    String id,
    String name, {
    int? expectedVersion,
  }) async {
    try {
      var query = _client.from('collections').update({'name': name}).eq('id', id);
      if (expectedVersion != null) {
        query = query.eq('version', expectedVersion);
      }
      final rows = await query.select();
      if (rows.isEmpty) {
        return Result.failure(
          expectedVersion == null
              ? const StorageFailure('Collection not found.')
              : const ConflictFailure(),
        );
      }
      return Result.success(Collection.fromJson(rows.first));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<void>> delete(String id) async {
    try {
      await _client.from('collections').delete().eq('id', id);
      return const Result.success(null);
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Collection>> duplicate(String id, String newName) async {
    try {
      final row = await _client.rpc<Map<String, dynamic>>(
        'duplicate_collection',
        params: {'source_id': id, 'new_name': newName},
      );
      return Result.success(Collection.fromJson(row));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }
}
