import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/audit/models/audit_entry.dart';

abstract interface class AuditRepository {
  /// Newest first. Pass the last entry's `createdAt` as [before] for the next
  /// page. Row Level Security hides entries the user may not read (viewers
  /// see none).
  Future<Result<List<AuditEntry>>> list(
    AuditFilter filter, {
    DateTime? before,
    int limit = 50,
  });
}
