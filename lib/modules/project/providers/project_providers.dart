import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/preferences/last_selection_store.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/organization/organization.dart';
import 'package:api_caffeine/modules/project/models/project.dart';
import 'package:api_caffeine/modules/project/models/project_member.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';
import 'package:api_caffeine/modules/project/repositories/project_repository.dart';
import 'package:api_caffeine/modules/project/repositories/project_repository_impl.dart';

/// Device preference key of the project the user last worked in.
const lastProjectIdKey = 'last_project_id';

final projectRepositoryProvider = Provider<ProjectRepository>(
  (ref) => ProjectRepositoryImpl(ref.watch(supabaseClientProvider)),
);

/// The id picked by the user (project switcher or invitation), restored from
/// the device. Null means "the first project of the organization".
final selectedProjectIdProvider =
    NotifierProvider<SelectedProjectIdNotifier, String?>(
      SelectedProjectIdNotifier.new,
    );

class SelectedProjectIdNotifier extends Notifier<String?> {
  @override
  String? build() =>
      ref.watch(lastSelectionStoreProvider).read(lastProjectIdKey);

  Future<void> select(String? id) async {
    state = id;
    await ref.read(lastSelectionStoreProvider).write(lastProjectIdKey, id);
  }
}

/// The current project: the selected one when it is still readable, else the
/// first project of the current organization. Reloads when the session user,
/// the organization or the selection changes.
/// Errors carry a `Failure` as the error object.
final currentProjectProvider = FutureProvider<Project>(
  (ref) async {
    final user = await ref.watch(sessionProvider.future);
    if (user == null) {
      throw const AuthFailure('No active session.');
    }
    final organizationId = ref.watch(selectedOrganizationIdProvider);
    final projectId = ref.watch(selectedProjectIdProvider);

    final result = await ref
        .watch(projectRepositoryProvider)
        .loadDefault(organizationId: organizationId, projectId: projectId);
    return result.when(
      success: (project) => project,
      failure: (failure) => throw failure,
    );
  },
  retry: (_, _) => null, // the shell offers a manual Retry instead
);

/// Projects of one organization the user can read.
final organizationProjectsProvider =
    FutureProvider.family<List<Project>, String>((ref, organizationId) async {
      final result = await ref
          .watch(projectRepositoryProvider)
          .list(organizationId);
      return result.when(
        success: (projects) => projects,
        failure: (failure) => throw failure,
      );
    }, retry: (_, _) => null);

/// The user's role in the current project. Null means access was removed.
/// Refresh it with `ref.invalidate(currentProjectRoleProvider)` on window
/// focus and when a write is rejected.
final currentProjectRoleProvider = FutureProvider<ProjectRole?>((ref) async {
  final project = await ref.watch(currentProjectProvider.future);
  final result = await ref.watch(projectRepositoryProvider).roleOf(project.id);
  return result.when(
    success: (role) => role,
    failure: (failure) => throw failure,
  );
}, retry: (_, _) => null);

/// Direct members of a project.
final projectMembersProvider =
    FutureProvider.family<List<ProjectMember>, String>((ref, projectId) async {
      final result = await ref
          .watch(projectRepositoryProvider)
          .members(projectId);
      return result.when(
        success: (members) => members,
        failure: (failure) => throw failure,
      );
    }, retry: (_, _) => null);

/// Teams with access to a project.
final projectTeamsProvider =
    FutureProvider.family<List<ProjectTeamAccess>, String>((
      ref,
      projectId,
    ) async {
      final result = await ref.watch(projectRepositoryProvider).teams(projectId);
      return result.when(
        success: (teams) => teams,
        failure: (failure) => throw failure,
      );
    }, retry: (_, _) => null);

/// Whether the user may change project content. True while the role is still
/// loading (no flicker of disabled buttons); viewers and removed users get
/// false. The server enforces this too; this only explains it in the UI.
final canEditProvider = Provider<bool>((ref) {
  final role = ref.watch(currentProjectRoleProvider);
  return role.when(
    data: (role) => role?.canEdit ?? false,
    loading: () => true,
    error: (_, _) => true,
  );
});

/// Tooltip for controls that are disabled because the user is a viewer.
const viewerTooltip = 'You have view-only access to this project';

final projectControllerProvider = Provider<ProjectController>(
  ProjectController.new,
);

/// What the project screens do; refreshes the lists it changed.
class ProjectController {
  ProjectController(this._ref);

  final Ref _ref;

  ProjectRepository get _repository => _ref.read(projectRepositoryProvider);

  Future<Result<Project>> create(String organizationId, String name) async {
    final valid = validateName(name, label: 'Project name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    final result = await _repository.create(organizationId, valid.name!);
    if (result.isSuccess) {
      _ref.invalidate(organizationProjectsProvider(organizationId));
    }
    return result;
  }

  Future<Result<Project>> rename(Project project, String name) async {
    final valid = validateName(name, label: 'Project name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    final result = await _repository.rename(project.id, valid.name!);
    if (result.isSuccess) {
      _ref.invalidate(organizationProjectsProvider(project.organizationId));
      _ref.invalidate(currentProjectProvider);
    }
    return result;
  }

  /// Leaves the project (removes the user's direct role) and moves on.
  Future<Result<void>> leave(Project project) async {
    final result = await _repository.leave(project.id);
    if (result.isSuccess) {
      await _ref.read(selectedProjectIdProvider.notifier).select(null);
      _ref.invalidate(organizationProjectsProvider(project.organizationId));
    }
    return result;
  }

  Future<Result<void>> setMemberRole(
    String projectId,
    String userId,
    ProjectRole role,
  ) async {
    final result = await _repository.setMemberRole(projectId, userId, role);
    if (result.isSuccess) _ref.invalidate(projectMembersProvider(projectId));
    return result;
  }

  Future<Result<void>> removeMember(String projectId, String userId) async {
    final result = await _repository.removeMember(projectId, userId);
    if (result.isSuccess) _ref.invalidate(projectMembersProvider(projectId));
    return result;
  }

  Future<Result<void>> setTeamRole(
    String projectId,
    String teamId,
    ProjectRole role,
  ) async {
    final result = await _repository.setTeamRole(projectId, teamId, role);
    if (result.isSuccess) _ref.invalidate(projectTeamsProvider(projectId));
    return result;
  }

  Future<Result<void>> removeTeam(String projectId, String teamId) async {
    final result = await _repository.removeTeam(projectId, teamId);
    if (result.isSuccess) _ref.invalidate(projectTeamsProvider(projectId));
    return result;
  }
}
