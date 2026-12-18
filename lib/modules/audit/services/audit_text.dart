import 'package:api_caffeine/modules/audit/models/audit_entry.dart';

/// Entity types that appear in the audit log, for the filter menu.
const auditEntityTypes = [
  'organization',
  'project',
  'team',
  'collection',
  'request',
  'pipeline',
  'mcp_server',
  'project_team',
  'project_member',
  'organization_member',
  'team_member',
  'invitation',
];

/// A readable sentence for an entry, for example `Created request`.
/// Actions with a dedicated name (`member.left`) read as written; the generic
/// `<entity>.<created|updated|deleted>` ones are phrased.
String describeAudit(AuditEntry entry) {
  final entity = entry.entityType.replaceAll('_', ' ');
  final verb = entry.action.split('.').last;
  return switch (verb) {
    'created' || 'inserted' => 'Created $entity',
    'updated' => 'Updated $entity',
    'deleted' => 'Deleted $entity',
    _ => entry.action.replaceAll('.', ' ').replaceAll('_', ' '),
  };
}

/// Names of the fields that changed (never values), if the entry has any.
List<String> changedFields(AuditEntry entry) {
  final fields = entry.metadata['fields'] ?? entry.metadata['changed_fields'];
  return fields is List ? [for (final f in fields) '$f'] : const [];
}
