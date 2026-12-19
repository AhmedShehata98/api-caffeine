import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/organization/models/organization.dart';
import 'package:api_caffeine/modules/organization/models/organization_member.dart';
import 'package:api_caffeine/modules/organization/repositories/organization_repository.dart';
import 'package:api_caffeine/modules/organization/repositories/organization_repository_impl.dart';
import 'package:api_caffeine/modules/organization/models/invitation.dart';
import 'package:api_caffeine/modules/organization/services/organization_service.dart';
import 'package:api_caffeine/core/error/result.dart';

/// Device preference key of the organization the user last worked in.
const lastOrganizationIdKey = 'last_org_id';

final organizationRepositoryProvider = Provider<OrganizationRepository>(
  (ref) => OrganizationRepositoryImpl(ref.watch(supabaseClientProvider)),
);

/// Organizations of the signed-in user with their role. Reloads when the
/// session user changes. Errors carry a `Failure`.
final organizationsProvider = FutureProvider<List<OrganizationMembership>>((
  ref,
) async {
  final user = await ref.watch(sessionProvider.future);
  if (user == null) throw const AuthFailure('No active session.');
  final result = await ref.watch(organizationRepositoryProvider).listMine();
  return result.when(
    success: (memberships) => memberships,
    failure: (failure) => throw failure,
  );
}, retry: (_, _) => null);

/// The id picked in the org switcher, restored from the device. Null means
/// "the default organization" (the first one the user owns).
final selectedOrganizationIdProvider =
    NotifierProvider<SelectedOrganizationIdNotifier, String?>(
      SelectedOrganizationIdNotifier.new,
    );

class SelectedOrganizationIdNotifier extends Notifier<String?> {
  @override
  String? build() =>
      ref.watch(lastSelectionStoreProvider).read(lastOrganizationIdKey);

  Future<void> select(String? id) async {
    state = id;
    await ref.read(lastSelectionStoreProvider).write(lastOrganizationIdKey, id);
  }
}

/// The active organization: the selected one if the user still belongs to it,
/// otherwise the oldest one (the personal organization), the same default the
/// project module opens.
final currentOrganizationProvider = FutureProvider<OrganizationMembership>((
  ref,
) async {
  final memberships = await ref.watch(organizationsProvider.future);
  if (memberships.isEmpty) {
    throw const StorageFailure('No organization found.');
  }
  final selected = ref.watch(selectedOrganizationIdProvider);
  return memberships.where((m) => m.organization.id == selected).firstOrNull ??
      memberships.first;
}, retry: (_, _) => null);

/// Members of one organization (with profile names and avatars).
final organizationMembersProvider =
    FutureProvider.family<List<OrganizationMember>, String>((ref, id) async {
      final result = await ref
          .watch(organizationRepositoryProvider)
          .members(id);
      return result.when(
        success: (members) => members,
        failure: (failure) => throw failure,
      );
    }, retry: (_, _) => null);

final organizationServiceProvider = Provider<OrganizationService>(
  (ref) => OrganizationService(ref.watch(organizationRepositoryProvider)),
);

/// Deleted organizations the user owns and can still restore.
final deletedOrganizationsProvider = FutureProvider<List<Organization>>((
  ref,
) async {
  final result = await ref.watch(organizationRepositoryProvider).listDeleted();
  return result.when(
    success: (orgs) => orgs,
    failure: (failure) => throw failure,
  );
}, retry: (_, _) => null);

/// What the organization screens do. Every method refreshes what it changed,
/// so screens only call it and show a failure if there is one.
final organizationControllerProvider = Provider<OrganizationController>(
  OrganizationController.new,
);

class OrganizationController {
  OrganizationController(this._ref);

  final Ref _ref;

  OrganizationService get _service => _ref.read(organizationServiceProvider);
  OrganizationRepository get _repository =>
      _ref.read(organizationRepositoryProvider);

  void _refreshOrganizations() {
    _ref.invalidate(organizationsProvider);
    _ref.invalidate(deletedOrganizationsProvider);
  }

  Future<void> _open(String organizationId) async {
    await _ref
        .read(selectedOrganizationIdProvider.notifier)
        .select(organizationId);
  }

  Future<Result<Organization>> create(String name) async {
    final result = await _service.create(name);
    if (result case Success(:final value)) {
      _refreshOrganizations();
      await _open(value.id);
      await _ref.read(selectProjectProvider)(null); // its default project
    }
    return result;
  }

  Future<Result<Organization>> convertToCompany(String id, String name) async {
    final result = await _service.convertToCompany(id, name);
    if (result.isSuccess) _refreshOrganizations();
    return result;
  }

  Future<Result<void>> softDelete(Organization org, String typedName) async {
    final result = await _service.softDelete(org, typedName);
    if (result.isSuccess) {
      await _ref.read(selectedOrganizationIdProvider.notifier).select(null);
      _refreshOrganizations();
    }
    return result;
  }

  Future<Result<Organization>> restore(String id) async {
    final result = await _repository.restore(id);
    if (result.isSuccess) _refreshOrganizations();
    return result;
  }

  Future<Result<void>> removeMember(String orgId, String userId) async {
    final result = await _repository.removeMember(orgId, userId);
    if (result.isSuccess) _ref.invalidate(organizationMembersProvider(orgId));
    return result;
  }

  Future<Result<void>> changeRole(
    String orgId,
    String userId,
    OrganizationRole role,
  ) async {
    final result = await _repository.changeMemberRole(orgId, userId, role);
    if (result.isSuccess) _ref.invalidate(organizationMembersProvider(orgId));
    return result;
  }

  Future<Result<void>> transferOwnership(String orgId, String userId) async {
    final result = await _repository.transferOwnership(orgId, userId);
    if (result.isSuccess) {
      _ref.invalidate(organizationMembersProvider(orgId));
      _refreshOrganizations();
    }
    return result;
  }

  Future<Result<CreatedInvitation>> invite({
    required String organizationId,
    String? projectId,
    String? teamId,
    required String role,
    int validDays = 7,
  }) => _repository.createInvitation(
    organizationId: organizationId,
    projectId: projectId,
    teamId: teamId,
    role: role,
    validDays: validDays,
  );

  Future<Result<InvitationPreview>> preview(String input) =>
      _service.preview(input);

  /// Accepts the invitation and opens what it gave access to.
  Future<Result<AcceptedInvitation>> accept(String input) async {
    final result = await _service.accept(input);
    if (result case Success(:final value)) {
      _refreshOrganizations();
      await _open(value.organizationId);
      await _ref.read(selectProjectProvider)(value.projectId);
    }
    return result;
  }
}

/// Asks whether the open project may be left, since that closes its request
/// tabs. The app wires it to the `requests` module in `app/di/`.
final confirmProjectSwitchProvider =
    Provider<Future<bool> Function(BuildContext)>(
      (ref) =>
          (_) async => true,
    );

/// Selects a project after an invitation. The `project` module owns that
/// selection and imports this module, so the app wires it in `app/di/`
/// (see `moduleWiring`); the default only forgets the old selection.
final selectProjectProvider =
    Provider<Future<void> Function(String? projectId)>((ref) => (_) async {});
