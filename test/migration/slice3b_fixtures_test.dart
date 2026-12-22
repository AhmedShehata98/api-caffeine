// Writes migration/fixtures/organization.json from the running Dart code. Run:
//   flutter test test/migration/slice3b_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/audit/models/audit_entry.dart';
import 'package:api_caffeine/modules/audit/services/audit_text.dart';
import 'package:api_caffeine/modules/audit/widgets/audit_log_panel.dart' show relativeTime;
import 'package:api_caffeine/modules/organization/models/invitation.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/models/organization_member.dart';
import 'package:api_caffeine/modules/organization/services/invite_link.dart';
import 'package:api_caffeine/modules/organization/services/organization_service.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('write organization fixtures', () {
    final names = <String>[
      '', '  ', 'Acme', '  Acme  ', 'x' * 255, 'x' * 256, ' ${'x' * 255} ', 'a\tb',
    ];
    final validate = {
      for (final n in names)
        n: {
          for (final label in ['Name', 'Organization name', 'Project name'])
            label: () {
              final r = validateName(n, label: label);
              return {'name': r.name, 'message': r.failure?.message};
            }(),
        },
    };

    final copies = [
      ['A', <String>[]],
      ['A', ['A copy']],
      ['A copy', ['A copy']],
      ['A copy', ['A copy', 'A copy 2']],
      ['A copy 2', ['A copy', 'A copy 2', 'a copy 3']],
      ['A', ['a COPY']],
      ['Copy', <String>[]],
    ];
    final nextCopies = [
      for (final c in copies)
        {
          'name': c[0],
          'existing': c[1],
          'result': nextCopyName(c[0] as String, c[1] as List<String>),
        },
    ];

    final invites = <String>[
      'api-caffeine://invite/abcDEF123_-xyz01', 'api-caffeine://invite/abc', 'api-caffeine://invite/',
      'api-caffeine://invite/a/b', 'api-caffeine://invite', 'api-caffeine://other/abc',
      'abcdefghijklmnop', 'abcdefghijklmno', 'abc def ghijklmnop', ' abcdefghijklmnop ',
      'https://x.y/abcdefghijklmnop', '', '   ', 'api-caffeine://invite/abcdefghijklmnop?x=1',
      'API-CAFFEINE://invite/abcdefghijklmnop', 'abc-def_ghi-jkl_mnop', 'abc/def/ghijklmnopqr',
      'api-caffeine-beta://invite/abcdefghijklmnop', 'api-caffeine://invite/abc/',
      'api-caffeine://invite//abcdefghijklmnop',
    ];
    final uris = [
      'api-caffeine://invite/abcdefghijklmnop', 'api-caffeine://auth-callback?code=1',
      'https://x.y/', 'api-caffeine://invite/', 'api-caffeine-beta://invite/abcdefghijklmnop',
    ];

    final failures = <Map<String, Object?>>[
      {'kind': 'storage', 'reason': 'invitation_expired', 'message': 'x'},
      {'kind': 'storage', 'reason': 'invitation_used', 'message': 'x'},
      {'kind': 'storage', 'reason': 'other', 'message': 'Plain'},
      {'kind': 'storage', 'reason': null, 'message': 'Plain'},
      {'kind': 'permission', 'code': 'invitation_expired', 'message': 'x'},
      {'kind': 'permission', 'code': 'invitation_used', 'message': 'x'},
      {'kind': 'permission', 'code': 'permission_denied', 'message': 'Denied'},
      {'kind': 'network', 'message': 'Offline'},
    ];
    String message(Map<String, Object?> f) {
      final m = f['message'] as String;
      final Failure failure = switch (f['kind']) {
        'storage' => StorageFailure(m, reason: f['reason'] as String?),
        'permission' => PermissionFailure(m, code: f['code'] as String),
        _ => NetworkFailure(m),
      };
      return invitationFailureMessage(failure);
    }

    InvitationPreview preview(String status) => InvitationPreview(
      organizationName: 'o',
      role: 'member',
      expiresAt: DateTime.utc(2030),
      status: status,
    );

    final members = [
      {'name': 'Maya', 'email': 'm@x.y', 'userId': 'abcdefghijkl'},
      {'name': '', 'email': 'm@x.y', 'userId': 'abcdefghijkl'},
      {'name': null, 'email': null, 'userId': 'abcdefghijkl'},
      {'name': null, 'email': '', 'userId': 'abcdefgh'},
      {'name': null, 'email': null, 'userId': 'abc'},
    ];

    AuditEntry entry(String action, String type, Map<String, dynamic> meta) =>
        AuditEntry(
          id: 'i', organizationId: 'o', action: action, entityType: type,
          metadata: meta, createdAt: DateTime.utc(2030),
        );
    final audits = [
      ['collection.created', 'collection', <String, dynamic>{}],
      ['request.inserted', 'request', <String, dynamic>{}],
      ['project.updated', 'project', {'fields': ['name', 'x']}],
      ['team.deleted', 'team', {'changed_fields': ['a']}],
      ['organization_member.role_changed', 'organization_member', <String, dynamic>{}],
      ['invitation.accepted', 'invitation', {'fields': 'not a list'}],
      ['mcp_server.created', 'mcp_server', {'fields': [1, 'b']}],
    ];

    final now = DateTime.utc(2030, 6, 15, 12);
    final ages = <Duration>[
      Duration.zero, const Duration(seconds: 59), const Duration(minutes: 1),
      const Duration(minutes: 59), const Duration(minutes: 60), const Duration(hours: 23),
      const Duration(hours: 24), const Duration(hours: 47), const Duration(hours: 48),
      const Duration(days: 29), const Duration(days: 30), const Duration(days: 400),
      const Duration(seconds: -30),
    ];

    final out = {
      'relativeTime': [
        for (final a in ages)
          {
            'ageSeconds': a.inSeconds,
            'text': relativeTime(now.subtract(a), now: now),
          },
      ],
      'validateName': validate,
      'maxNameLength': maxNameLength,
      'nextCopyName': nextCopies,
      'inviteTokens': {for (final i in invites) i: parseInviteToken(i)},
      'inviteFromUri': {for (final u in uris) u: inviteTokenFromUri(Uri.parse(u))},
      'invitationFailureMessages': [
        for (final f in failures) {'input': f, 'message': message(f)},
      ],
      'invitationProblems': {
        for (final s in ['pending', 'expired', 'used', 'accepted', ''])
          s: invitationProblem(preview(s)),
      },
      'memberDisplayNames': [
        for (final m in members)
          {
            ...m,
            'displayName': OrganizationMember(
              userId: m['userId']!,
              role: OrganizationRole.member,
              name: m['name'],
              email: m['email'],
            ).displayName,
          },
      ],
      'roles': {
        'orgIsAdmin': {for (final r in OrganizationRole.values) r.name: r.isAdmin},
        'projectCanEdit': {for (final r in ProjectRole.values) r.name: r.canEdit},
        'projectParse': {
          for (final v in ['editor', 'viewer', 'owner', '', null]) '$v': ProjectRole.parse(v)?.name,
        },
      },
      'audit': [
        for (final a in audits)
          {
            'action': a[0],
            'entityType': a[1],
            'metadata': a[2],
            'text': describeAudit(entry(a[0] as String, a[1] as String, a[2] as Map<String, dynamic>)),
            'fields': changedFields(entry(a[0] as String, a[1] as String, a[2] as Map<String, dynamic>)),
          },
      ],
      'auditEntityTypes': auditEntityTypes,
    };
    File('migration/fixtures/organization.json').writeAsStringSync(
      const JsonEncoder.withIndent('  ').convert(out),
    );
  });
}
