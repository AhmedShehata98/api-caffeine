import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/team/models/team.dart';

abstract interface class TeamRepository {
  Future<Result<List<Team>>> list(String organizationId);

  Future<Result<Team>> create(String organizationId, String name);

  Future<Result<Team>> rename(String teamId, String name);

  Future<Result<void>> delete(String teamId);

  Future<Result<List<TeamMember>>> members(String teamId);

  /// The user must already be a member of the team's organization.
  Future<Result<void>> setMemberRole(
    String teamId,
    String userId,
    TeamRole role,
  );

  Future<Result<void>> removeMember(String teamId, String userId);
}
