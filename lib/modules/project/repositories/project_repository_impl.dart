import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/project/models/project.dart';
import 'package:api_caffeine/modules/project/models/project_member.dart';
import 'package:api_caffeine/modules/project/models/project_role.dart';
import 'package:api_caffeine/modules/project/repositories/project_repository.dart';

/// Without a limit a blocked connection keeps the shell loading forever.
const _requestTimeout = Duration(seconds: 20);

class ProjectRepositoryImpl implements ProjectRepository {
  ProjectRepositoryImpl(this._client);

  final SupabaseClient _client;

  Future<Result<T>> _guard<T>(Future<T> Function() run) async {
    try {
      return Result.success(await run().timeout(_requestTimeout));
    } on Failure catch (failure) {
      return Result.failure(failure);
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  Future<Project?> _first({String? organizationId, String? projectId}) async {
    // Row Level Security limits this to projects the user can read.
    var query = _client.from('projects').select().isFilter('deleted_at', null);
    if (organizationId != null) {
      query = query.eq('organization_id', organizationId);
    }
    if (projectId != null) query = query.eq('id', projectId);
    final row = await query.order('created_at').limit(1).maybeSingle();
    return row == null ? null : Project.fromJson(row);
  }

  @override
  Future<Result<Project>> loadDefault({
    String? organizationId,
    String? projectId,
  }) => _guard(() async {
    final project =
        (projectId == null ? null : await _first(projectId: projectId)) ??
        (organizationId == null
            ? null
            : await _first(organizationId: organizationId)) ??
        await _first();
    if (project == null) throw const StorageFailure('No project found.');
    return project;
  });

  @override
  Future<Result<List<Project>>> list(String organizationId) => _guard(() async {
    final rows = await _client
        .from('projects')
        .select()
        .eq('organization_id', organizationId)
        .isFilter('deleted_at', null)
        .order('created_at');
    return rows.map(Project.fromJson).toList();
  });

  @override
  Future<Result<ProjectRole?>> roleOf(String projectId) => _guard(() async {
    final role = await _client.rpc<dynamic>(
      'project_role',
      params: {'proj_id': projectId},
    );
    return ProjectRole.parse(role);
  });

  @override
  Future<Result<Project>> create(String organizationId, String name) =>
      _guard(() async {
        final data = await _client.rpc<dynamic>(
          'create_project',
          params: {'org_id': organizationId, 'project_name': name},
        );
        return Project.fromJson(
          (data is List ? data.first : data) as Map<String, dynamic>,
        );
      });

  @override
  Future<Result<Project>> rename(String projectId, String name) =>
      _guard(() async {
        final row = await _client
            .from('projects')
            .update({'name': name})
            .eq('id', projectId)
            .select()
            .single();
        return Project.fromJson(row);
      });

  @override
  Future<Result<void>> leave(String projectId) => _guard(
    () => _client.rpc<dynamic>('leave_project', params: {'proj_id': projectId}),
  );

  @override
  Future<Result<List<ProjectMember>>> members(String projectId) =>
      _guard(() async {
        final rows = await _client
            .from('project_members')
            .select('user_id, role, users(name:full_name, email, avatar_url)')
            .eq('project_id', projectId)
            .order('created_at');
        return [
          for (final row in rows)
            () {
              final user = (row['users'] as Map<String, dynamic>?) ?? const {};
              return ProjectMember(
                userId: row['user_id'] as String,
                role: ProjectRole.parse(row['role']) ?? ProjectRole.viewer,
                name: user['name'] as String?,
                email: user['email'] as String?,
                avatarUrl: user['avatar_url'] as String?,
              );
            }(),
        ];
      });

  @override
  Future<Result<List<ProjectTeamAccess>>> teams(String projectId) =>
      _guard(() async {
        final rows = await _client
            .from('project_teams')
            .select('team_id, role, teams(name)')
            .eq('project_id', projectId)
            .order('created_at');
        return [
          for (final row in rows)
            ProjectTeamAccess(
              teamId: row['team_id'] as String,
              teamName:
                  ((row['teams'] as Map<String, dynamic>?)?['name']
                      as String?) ??
                  '',
              role: ProjectRole.parse(row['role']) ?? ProjectRole.viewer,
            ),
        ];
      });

  @override
  Future<Result<void>> setMemberRole(
    String projectId,
    String userId,
    ProjectRole role,
  ) => _guard(
    () => _client.from('project_members').upsert({
      'project_id': projectId,
      'user_id': userId,
      'role': role.name,
    }),
  );

  @override
  Future<Result<void>> removeMember(String projectId, String userId) => _guard(
    () => _client
        .from('project_members')
        .delete()
        .eq('project_id', projectId)
        .eq('user_id', userId),
  );

  @override
  Future<Result<void>> setTeamRole(
    String projectId,
    String teamId,
    ProjectRole role,
  ) => _guard(
    () => _client.from('project_teams').upsert({
      'project_id': projectId,
      'team_id': teamId,
      'role': role.name,
    }),
  );

  @override
  Future<Result<void>> removeTeam(String projectId, String teamId) => _guard(
    () => _client
        .from('project_teams')
        .delete()
        .eq('project_id', projectId)
        .eq('team_id', teamId),
  );
}
