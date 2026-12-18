import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/audit/audit.dart';

AuditEntry _entry(String action, String type, [Map<String, dynamic>? meta]) =>
    AuditEntry(
      id: 'a',
      organizationId: 'o',
      action: action,
      entityType: type,
      metadata: meta ?? const {},
      createdAt: DateTime(2026),
    );

void main() {
  test('phrases generic and dedicated actions', () {
    expect(describeAudit(_entry('request.created', 'request')), 'Created request');
    expect(describeAudit(_entry('request.updated', 'request')), 'Updated request');
    expect(describeAudit(_entry('team.deleted', 'team')), 'Deleted team');
    expect(describeAudit(_entry('ownership.transferred', 'organization')), 'ownership transferred');
    expect(describeAudit(_entry('member.left', 'project_member')), 'member left');
  });

  test('lists changed field names only', () {
    final entry = _entry('request.updated', 'request', {
      'fields': ['name', 'url'],
    });
    expect(changedFields(entry), ['name', 'url']);
    expect(changedFields(_entry('x.created', 'x')), isEmpty);
  });
}
