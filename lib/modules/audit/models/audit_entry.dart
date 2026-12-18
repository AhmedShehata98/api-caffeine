import 'package:freezed_annotation/freezed_annotation.dart';

part 'audit_entry.freezed.dart';
part 'audit_entry.g.dart';

/// One row of the append-only audit log. [metadata] holds field NAMES (and
/// non-sensitive roles), never values.
@freezed
abstract class AuditEntry with _$AuditEntry {
  const factory AuditEntry({
    required String id,
    required String organizationId,
    String? projectId,
    String? actorId,
    required String action,
    required String entityType,
    String? entityId,
    @Default({}) Map<String, dynamic> metadata,
    required DateTime createdAt,
  }) = _AuditEntry;

  factory AuditEntry.fromJson(Map<String, dynamic> json) =>
      _$AuditEntryFromJson(json);
}

/// Filters of the audit log screen. Null fields do not filter.
@freezed
abstract class AuditFilter with _$AuditFilter {
  const factory AuditFilter({
    required String organizationId,
    String? projectId,
    String? actorId,
    String? entityType,
    String? action,
    DateTime? from,
    DateTime? to,
  }) = _AuditFilter;
}
