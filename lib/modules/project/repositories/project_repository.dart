import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/project/models/project.dart';
import 'package:api_caffeine/modules/project/models/project_member.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';

abstract interface class ProjectRepository {
  /// The project to open: [projectId] if the user can still read it, else the
  /// oldest project of [organizationId], else the oldest one they can access.
  Future<Result<Project>> loadDefault({
    String? organizationId,
    String? projectId,
  });

  Future<Result<List<Project>>> list(String organizationId);

  /// The user's effective role, or null when they have no access any more
  /// (removed from the project or the organization).
  Future<Result<ProjectRole?>> roleOf(String projectId);

  Future<Result<Project>> create(String organizationId, String name);

  Future<Result<Project>> rename(String projectId, String name);

  Future<Result<void>> leave(String projectId);

  Future<Result<List<ProjectMember>>> members(String projectId);

  Future<Result<List<ProjectTeamAccess>>> teams(String projectId);

  Future<Result<void>> setMemberRole(
    String projectId,
    String userId,
    ProjectRole role,
  );

  Future<Result<void>> removeMember(String projectId, String userId);

  Future<Result<void>> setTeamRole(
    String projectId,
    String teamId,
    ProjectRole role,
  );

  Future<Result<void>> removeTeam(String projectId, String teamId);
}
