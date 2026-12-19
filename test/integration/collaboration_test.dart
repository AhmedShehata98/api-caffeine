@Tags(['integration'])
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart' show SupabaseClient;
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/realtime/project_realtime.dart';
import 'package:api_caffeine/modules/collections/repositories/collection_repository_impl.dart';
import 'package:api_caffeine/modules/environments/models/environment_variable.dart';
import 'package:api_caffeine/modules/environments/repositories/environment_repository_impl.dart';
import 'package:api_caffeine/modules/organization/repositories/organization_repository_impl.dart';
import 'package:api_caffeine/modules/organization/services/organization_service.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';
import 'package:api_caffeine/modules/project/repositories/project_repository_impl.dart';

import 'support/local_account.dart';

/// Real PostgREST/Realtime JWT checks of the collaboration rules against a
/// local Supabase that was seeded by `supabase db reset` (never production):
///
///   flutter test test/integration/collaboration_test.dart \
///     --dart-define=SUPABASE_URL=http://127.0.0.1:54321 \
///     --dart-define=SUPABASE_ANON_KEY=ANON_KEY_FROM_SUPABASE_STATUS
///
/// Uses the seed users: dev@ (owner of "Dev Team") and dev2@ (plain member,
/// viewer on the "Platform" project).
const _url = String.fromEnvironment('SUPABASE_URL');
const _key = String.fromEnvironment('SUPABASE_ANON_KEY');

const _platformId = '55555555-5555-5555-5555-555555555555';
const _dev2Id = '22222222-2222-2222-2222-222222222222';

Future<SupabaseClient> _signIn(String email) async {
  final client = SupabaseClient(_url, _key);
  await client.auth.signInWithPassword(email: email, password: 'password123');
  return client;
}

Future<SupabaseClient> _newUser() => signUpLocalAccount(_url, _key);

void main() {
  final skip = _url.isEmpty || _key.isEmpty
      ? 'Set SUPABASE_URL and SUPABASE_ANON_KEY to run against local Supabase.'
      : null;

  test('roles decide what each user can read and write', () async {
    final dev = await _signIn('dev@api-caffeine.local');
    final viewer = await _signIn('dev2@api-caffeine.local');
    final guest = await _newUser();
    addTearDown(() async {
      await dev.dispose();
      await viewer.dispose();
      await guest.dispose();
    });

    final devProjects = ProjectRepositoryImpl(dev);
    final viewerProjects = ProjectRepositoryImpl(viewer);
    final guestProjects = ProjectRepositoryImpl(guest);

    expect(
      (await devProjects.roleOf(_platformId)).valueOrNull,
      ProjectRole.editor,
    );
    expect(
      (await viewerProjects.roleOf(_platformId)).valueOrNull,
      ProjectRole.viewer,
    );
    expect((await guestProjects.roleOf(_platformId)).valueOrNull, isNull);

    // Viewer reads but cannot write (RLS answers with a permission failure).
    final viewerCollections = CollectionRepositoryImpl(viewer);
    expect((await viewerCollections.list(_platformId)).valueOrNull, isNotEmpty);
    final denied = await viewerCollections.create(
      projectId: _platformId,
      name: 'Nope',
      position: 99,
    );
    expect(denied.failureOrNull, isA<PermissionFailure>());

    // The outsider sees nothing.
    expect(
      (await CollectionRepositoryImpl(guest).list(_platformId)).valueOrNull,
      isEmpty,
    );
  }, skip: skip);

  test('stale version fails with a conflict', () async {
    final dev = await _signIn('dev@api-caffeine.local');
    addTearDown(dev.dispose);
    final collections = CollectionRepositoryImpl(dev);

    final created = (await collections.create(
      projectId: _platformId,
      name: 'Versioned',
      position: 90,
    )).valueOrNull!;
    addTearDown(() => collections.delete(created.id));

    final first = (await collections.rename(
      created.id,
      'Versioned 2',
      expectedVersion: created.version,
    )).valueOrNull!;
    expect(first.version, created.version + 1);

    final stale = await collections.rename(
      created.id,
      'Versioned 3',
      expectedVersion: created.version,
    );
    expect(stale.failureOrNull, isA<ConflictFailure>());
  }, skip: skip);

  test('secret variables never leave the device', () async {
    final dev = await _signIn('dev@api-caffeine.local');
    addTearDown(dev.dispose);
    final environments = EnvironmentRepositoryImpl(dev);

    final env = (await environments.create(
      projectId: _platformId,
      name: 'Integration env',
    )).valueOrNull!;
    addTearDown(() => environments.delete(env.id));

    final saved = (await environments.saveVariables(env.id, const [
      EnvironmentVariable(key: 'baseUrl', value: 'http://x'),
      EnvironmentVariable(key: 'token', value: 'super-secret', secret: true),
    ])).valueOrNull!;

    expect(saved.variables.map((v) => v.key), ['baseUrl', 'token']);
    expect(saved.variables.last.value, isEmpty); // placeholder only
    expect(saved.variables.every((v) => v.id != null), isTrue);

    // Removing a row deletes it; keeping one keeps its id.
    final trimmed = (await environments.saveVariables(env.id, [
      saved.variables.first,
    ])).valueOrNull!;
    expect(trimmed.variables, hasLength(1));
    expect(trimmed.variables.single.id, saved.variables.first.id);
  }, skip: skip);

  test('RPC errors carry a friendly message and code', () async {
    final user = await _newUser();
    addTearDown(user.dispose);
    final repository = OrganizationRepositoryImpl(user);
    final personal = (await repository.listMine()).valueOrNull!.single;

    final result = await repository.softDelete(
      personal.organization.id,
      personal.organization.name,
    );

    expect(result.failureOrNull, isA<PermissionFailure>());
    expect(
      (result.failureOrNull! as PermissionFailure).code,
      'personal_protected',
    );
  }, skip: skip);

  test(
    'realtime delivers inserts only to users with access',
    () async {
      final dev = await _signIn('dev@api-caffeine.local');
      final viewer = await _signIn('dev2@api-caffeine.local');
      final guest = await _newUser();
      addTearDown(() async {
        await dev.dispose();
        await viewer.dispose();
        await guest.dispose();
      });

      final viewerChannel = ProjectRealtime(viewer, _platformId)
        ..start(
          self: const PresenceUser(userId: _dev2Id, name: 'dev2'),
        );
      final guestChannel = ProjectRealtime(guest, _platformId)
        ..start(
          self: PresenceUser(userId: guest.auth.currentUser!.id, name: 'guest'),
        );
      addTearDown(viewerChannel.dispose);
      addTearDown(guestChannel.dispose);

      final viewerSaw = <ProjectChange>[];
      final guestSaw = <ProjectChange>[];
      viewerChannel.changes.listen(viewerSaw.add);
      guestChannel.changes.listen(guestSaw.add);
      // Let both channels join before the write.
      await Future<void>.delayed(const Duration(seconds: 4));

      final collections = CollectionRepositoryImpl(dev);
      final created = (await collections.create(
        projectId: _platformId,
        name: 'Realtime probe',
        position: 91,
      )).valueOrNull!;
      addTearDown(() => collections.delete(created.id));

      await Future<void>.delayed(const Duration(seconds: 4));

      expect(
        viewerSaw.where(
          (c) =>
              c.table == 'collections' &&
              c.type == ChangeType.insert &&
              c.id == created.id,
        ),
        hasLength(1),
      );
      expect(
        guestSaw.where((c) => c.type != ChangeType.delete),
        isEmpty,
        reason: 'a user without access must not receive inserts or updates',
      );

      // Presence lists the viewer for both people in the project.
      expect(viewerChannel.users.map((u) => u.userId), contains(_dev2Id));
    },
    timeout: const Timeout(Duration(seconds: 60)),
    skip: skip,
  );

  test(
    'end-to-end: invite, role changes, removal, delete and restore',
    () async {
      final owner = await _signIn('dev@api-caffeine.local');
      final member = await _signIn('dev2@api-caffeine.local');
      addTearDown(() async {
        await owner.dispose();
        await member.dispose();
      });
      final ownerOrgs = OrganizationRepositoryImpl(owner);
      final memberOrgs = OrganizationRepositoryImpl(member);
      final ownerProjects = ProjectRepositoryImpl(owner);
      final memberProjects = ProjectRepositoryImpl(member);

      // A new company organization with one project.
      final name = 'E2E ${DateTime.now().microsecondsSinceEpoch}';
      final org = (await ownerOrgs.create(name)).valueOrNull!;
      final project = (await ownerProjects.create(
        org.id,
        'Shared',
      )).valueOrNull!;

      // The owner invites someone to the project as editor; the link is
      // previewed and accepted by the other user.
      final invite = (await ownerOrgs.createInvitation(
        organizationId: org.id,
        projectId: project.id,
        role: 'editor',
      )).valueOrNull!;
      final preview = (await memberOrgs.previewInvitation(invite.token))
          .valueOrNull!;
      expect(preview.status, 'valid');
      expect(preview.organizationName, name);
      expect(
        (await memberOrgs.acceptInvitation(invite.token)).isSuccess,
        isTrue,
      );
      expect(
        (await memberProjects.roleOf(project.id)).valueOrNull,
        ProjectRole.editor,
      );

      // Role lowered while they are connected.
      await ownerProjects.setMemberRole(
        project.id,
        _dev2Id,
        ProjectRole.viewer,
      );
      expect(
        (await memberProjects.roleOf(project.id)).valueOrNull,
        ProjectRole.viewer,
      );
      final denied = await CollectionRepositoryImpl(member)
          .create(projectId: project.id, name: 'Nope', position: 0);
      expect(denied.failureOrNull, isA<PermissionFailure>());
      expect(
        denied.failureOrNull!.message,
        'Permission denied for this action',
      );

      // Removed from the project: no role, and the used link cannot bring
      // them back.
      await ownerProjects.removeMember(project.id, _dev2Id);
      expect((await memberProjects.roleOf(project.id)).valueOrNull, isNull);
      final again = await memberOrgs.acceptInvitation(invite.token);
      expect(
        invitationFailureMessage(again.failureOrNull!),
        'Invitation already used',
      );

      // Deleting needs the exact name; the owner can restore it.
      final wrong = await ownerOrgs.softDelete(org.id, 'wrong');
      expect(wrong.isSuccess, isFalse);
      expect((await ownerOrgs.softDelete(org.id, name)).isSuccess, isTrue);
      expect(
        (await ownerOrgs.listDeleted()).valueOrNull!.map((o) => o.id),
        contains(org.id),
      );
      expect((await ownerOrgs.restore(org.id)).isSuccess, isTrue);

      // Ownership moves to a member; the previous owner becomes admin.
      final join = (await ownerOrgs.createInvitation(
        organizationId: org.id,
        role: 'member',
      )).valueOrNull!;
      expect((await memberOrgs.acceptInvitation(join.token)).isSuccess, isTrue);
      expect(
        (await ownerOrgs.transferOwnership(org.id, _dev2Id)).isSuccess,
        isTrue,
      );
      final mine = (await ownerOrgs.listMine()).valueOrNull!;
      expect(
        mine.firstWhere((m) => m.organization.id == org.id).role.name,
        'admin',
      );
    },
    skip: skip,
  );
}
