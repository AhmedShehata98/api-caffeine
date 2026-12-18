import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/audit/models/audit_entry.dart';
import 'package:api_caffeine/modules/audit/repositories/audit_repository.dart';
import 'package:api_caffeine/modules/audit/repositories/audit_repository_impl.dart';

final auditRepositoryProvider = Provider<AuditRepository>(
  (ref) => AuditRepositoryImpl(ref.watch(supabaseClientProvider)),
);

/// The first page of the audit log for [filter]. Errors carry a `Failure`.
final auditLogProvider = FutureProvider.family<List<AuditEntry>, AuditFilter>((
  ref,
  filter,
) async {
  final result = await ref.watch(auditRepositoryProvider).list(filter);
  return result.when(
    success: (entries) => entries,
    failure: (failure) => throw failure,
  );
}, retry: (_, _) => null);

/// Loads further pages for the audit screen (UI never calls the repository).
final auditPagerProvider = Provider<AuditPager>(
  (ref) => AuditPager(ref.watch(auditRepositoryProvider)),
);

class AuditPager {
  AuditPager(this._repository);

  final AuditRepository _repository;

  static const pageSize = 50;

  /// Entries older than [before] (newest page when null).
  Future<Result<List<AuditEntry>>> page(AuditFilter filter, {DateTime? before}) =>
      _repository.list(filter, before: before, limit: pageSize);
}
