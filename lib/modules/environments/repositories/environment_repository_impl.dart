import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/environments/models/environment.dart';
import 'package:api_caffeine/modules/environments/models/environment_variable.dart';
import 'package:api_caffeine/modules/environments/repositories/environment_repository.dart';

/// Environments live in `environments`; their variables are `env_vars` rows.
/// Secret rows always have an empty `value` (a CHECK enforces it): the real
/// value stays on the device.
class EnvironmentRepositoryImpl implements EnvironmentRepository {
  EnvironmentRepositoryImpl(this._client);

  final SupabaseClient _client;

  static const _select = '*, env_vars(*)';

  /// Maps an environment row with its embedded `env_vars` to the model.
  static Environment _environment(Map<String, dynamic> row) {
    final vars = [
      ...((row['env_vars'] as List?) ?? const []).cast<Map<String, dynamic>>(),
    ]..sort((a, b) => (a['position'] as int).compareTo(b['position'] as int));
    return Environment.fromJson({
      ...row,
      'variables': [
        for (final v in vars)
          {
            'id': v['id'],
            'key': v['key'],
            'value': v['value'],
            'secret': v['secret'],
            'enabled': v['enabled'],
          },
      ],
    });
  }

  @override
  Future<Result<List<Environment>>> list(String projectId) async {
    try {
      final rows = await _client
          .from('environments')
          .select(_select)
          .eq('project_id', projectId)
          .order('created_at');
      return Result.success(rows.map(_environment).toList());
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Environment>> create({
    required String projectId,
    required String name,
  }) async {
    try {
      final row = await _client
          .from('environments')
          .insert({'project_id': projectId, 'name': name})
          .select(_select)
          .single();
      return Result.success(_environment(row));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Environment>> rename(
    String id,
    String name, {
    int? expectedVersion,
  }) => _update(id, {'name': name}, expectedVersion);

  @override
  Future<Result<Environment>> setProduction(
    String id,
    bool isProduction, {
    int? expectedVersion,
  }) => _update(id, {'is_production': isProduction}, expectedVersion);

  Future<Result<Environment>> _update(
    String id,
    Map<String, Object?> values,
    int? expectedVersion,
  ) async {
    try {
      var query = _client.from('environments').update(values).eq('id', id);
      if (expectedVersion != null) {
        query = query.eq('version', expectedVersion);
      }
      final rows = await query.select(_select);
      if (rows.isEmpty) {
        return Result.failure(
          expectedVersion == null
              ? const StorageFailure('Environment not found.')
              : const ConflictFailure(),
        );
      }
      return Result.success(_environment(rows.first));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<Environment>> saveVariables(
    String id,
    List<EnvironmentVariable> variables,
  ) async {
    try {
      Map<String, Object?> row(EnvironmentVariable v, int position) => {
        'environment_id': id,
        'key': v.key,
        // Secrets never leave the device; the database rejects a value.
        'value': v.secret ? '' : v.value,
        'secret': v.secret,
        'enabled': v.enabled,
        'position': position,
      };

      final existing = <Map<String, Object?>>[];
      final added = <Map<String, Object?>>[];
      for (var i = 0; i < variables.length; i++) {
        final v = variables[i];
        if (v.id == null) {
          added.add(row(v, i));
        } else {
          existing.add({'id': v.id, ...row(v, i)});
        }
      }
      // Write first, delete last: a failure in between loses nothing.
      if (existing.isNotEmpty) {
        await _client.from('env_vars').upsert(existing);
      }
      final inserted = added.isEmpty
          ? const <Map<String, dynamic>>[]
          : await _client.from('env_vars').insert(added).select('id');
      final keep = [
        for (final v in variables)
          if (v.id != null) v.id!,
        for (final r in inserted) r['id'] as String,
      ];
      var remove = _client.from('env_vars').delete().eq('environment_id', id);
      if (keep.isNotEmpty) {
        remove = remove.not('id', 'in', '(${keep.join(',')})');
      }
      await remove;

      final fresh = await _client
          .from('environments')
          .select(_select)
          .eq('id', id)
          .single();
      return Result.success(_environment(fresh));
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<void>> delete(String id) async {
    try {
      await _client.from('environments').delete().eq('id', id);
      return const Result.success(null);
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }
}
