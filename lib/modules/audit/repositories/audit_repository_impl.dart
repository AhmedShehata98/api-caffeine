import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/audit/models/audit_entry.dart';
import 'package:api_caffeine/modules/audit/repositories/audit_repository.dart';

class AuditRepositoryImpl implements AuditRepository {
  AuditRepositoryImpl(this._client);

  final SupabaseClient _client;

  @override
  Future<Result<List<AuditEntry>>> list(
    AuditFilter filter, {
    DateTime? before,
    int limit = 50,
  }) async {
    try {
      var query = _client
          .from('audit_logs')
          .select()
          .eq('organization_id', filter.organizationId);
      if (filter.projectId != null) {
        query = query.eq('project_id', filter.projectId!);
      }
      if (filter.actorId != null) query = query.eq('actor_id', filter.actorId!);
      if (filter.entityType != null) {
        query = query.eq('entity_type', filter.entityType!);
      }
      if (filter.action != null) query = query.eq('action', filter.action!);
      if (filter.from != null) {
        query = query.gte('created_at', filter.from!.toUtc().toIso8601String());
      }
      final upper = before ?? filter.to;
      if (upper != null) {
        query = query.lt('created_at', upper.toUtc().toIso8601String());
      }
      final rows = await query.order('created_at', ascending: false).limit(limit);
      return Result.success(rows.map(AuditEntry.fromJson).toList());
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }
}
