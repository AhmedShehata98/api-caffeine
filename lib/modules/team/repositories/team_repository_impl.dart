import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/team/models/team.dart';
import 'package:api_caffeine/modules/team/repositories/team_repository.dart';

class TeamRepositoryImpl implements TeamRepository {
  TeamRepositoryImpl(this._client);

  final SupabaseClient _client;

  Future<Result<T>> _guard<T>(Future<T> Function() run) async {
    try {
      return Result.success(await run());
    } on Object catch (error) {
      return Result.failure(mapSupabaseError(error));
    }
  }

  @override
  Future<Result<List<Team>>> list(String organizationId) => _guard(() async {
    final rows = await _client
        .from('teams')
        .select()
        .eq('organization_id', organizationId)
        .order('name');
    return rows.map(Team.fromJson).toList();
  });

  @override
  Future<Result<Team>> create(String organizationId, String name) =>
      _guard(() async {
        final data = await _client.rpc<dynamic>(
          'create_team',
          params: {'org_id': organizationId, 'team_name': name},
        );
        return Team.fromJson(
          (data is List ? data.first : data) as Map<String, dynamic>,
        );
      });

  @override
  Future<Result<Team>> rename(String teamId, String name) => _guard(() async {
    final row = await _client
        .from('teams')
        .update({'name': name})
        .eq('id', teamId)
        .select()
        .single();
    return Team.fromJson(row);
  });

  @override
  Future<Result<void>> delete(String teamId) =>
      _guard(() => _client.from('teams').delete().eq('id', teamId));

  @override
  Future<Result<List<TeamMember>>> members(String teamId) => _guard(() async {
    final rows = await _client
        .from('team_members')
        .select('user_id, role, users(name:full_name, email, avatar_url)')
        .eq('team_id', teamId)
        .order('created_at');
    return [
      for (final row in rows)
        () {
          final user = (row['users'] as Map<String, dynamic>?) ?? const {};
          return TeamMember(
            userId: row['user_id'] as String,
            role: TeamRole.values.byName(row['role'] as String),
            name: user['name'] as String?,
            email: user['email'] as String?,
            avatarUrl: user['avatar_url'] as String?,
          );
        }(),
    ];
  });

  @override
  Future<Result<void>> setMemberRole(
    String teamId,
    String userId,
    TeamRole role,
  ) => _guard(
    () => _client.from('team_members').upsert({
      'team_id': teamId,
      'user_id': userId,
      'role': role.name,
    }),
  );

  @override
  Future<Result<void>> removeMember(String teamId, String userId) => _guard(
    () => _client
        .from('team_members')
        .delete()
        .eq('team_id', teamId)
        .eq('user_id', userId),
  );
}
