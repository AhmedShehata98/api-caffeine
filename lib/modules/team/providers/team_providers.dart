import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/team/models/team.dart';
import 'package:api_caffeine/modules/team/repositories/team_repository.dart';
import 'package:api_caffeine/modules/team/repositories/team_repository_impl.dart';

final teamRepositoryProvider = Provider<TeamRepository>(
  (ref) => TeamRepositoryImpl(ref.watch(supabaseClientProvider)),
);

/// Teams of one organization. Errors carry a `Failure`.
final organizationTeamsProvider = FutureProvider.family<List<Team>, String>((
  ref,
  organizationId,
) async {
  final result = await ref.watch(teamRepositoryProvider).list(organizationId);
  return result.when(
    success: (teams) => teams,
    failure: (failure) => throw failure,
  );
}, retry: (_, _) => null);

/// Members of one team.
final teamMembersProvider = FutureProvider.family<List<TeamMember>, String>((
  ref,
  teamId,
) async {
  final result = await ref.watch(teamRepositoryProvider).members(teamId);
  return result.when(
    success: (members) => members,
    failure: (failure) => throw failure,
  );
}, retry: (_, _) => null);

final teamControllerProvider = Provider<TeamController>(TeamController.new);

/// What the team screens do; refreshes the lists it changed.
class TeamController {
  TeamController(this._ref);

  final Ref _ref;

  TeamRepository get _repository => _ref.read(teamRepositoryProvider);

  Future<Result<Team>> create(String organizationId, String name) async {
    final valid = validateName(name, label: 'Team name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    final result = await _repository.create(organizationId, valid.name!);
    if (result.isSuccess) _ref.invalidate(organizationTeamsProvider(organizationId));
    return result;
  }

  Future<Result<Team>> rename(Team team, String name) async {
    final valid = validateName(name, label: 'Team name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    final result = await _repository.rename(team.id, valid.name!);
    if (result.isSuccess) {
      _ref.invalidate(organizationTeamsProvider(team.organizationId));
    }
    return result;
  }

  Future<Result<void>> delete(Team team) async {
    final result = await _repository.delete(team.id);
    if (result.isSuccess) {
      _ref.invalidate(organizationTeamsProvider(team.organizationId));
    }
    return result;
  }

  Future<Result<void>> setMemberRole(
    String teamId,
    String userId,
    TeamRole role,
  ) async {
    final result = await _repository.setMemberRole(teamId, userId, role);
    if (result.isSuccess) _ref.invalidate(teamMembersProvider(teamId));
    return result;
  }

  Future<Result<void>> removeMember(String teamId, String userId) async {
    final result = await _repository.removeMember(teamId, userId);
    if (result.isSuccess) _ref.invalidate(teamMembersProvider(teamId));
    return result;
  }
}
