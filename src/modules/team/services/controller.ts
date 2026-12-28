import type { Result } from "../../../lib/ipc/result";
import { getTeamRepository } from "./instance";
import type { Team, TeamRole } from "./models";
import { refreshTeamMembers, refreshTeams } from "./cache";
import { TeamService } from "./service";

const repository = getTeamRepository;
const service = () => new TeamService(repository());

/** Port of `TeamController`. */
export const teamController = {
  async create(organizationId: string, name: string): Promise<Result<Team>> {
    const result = await service().create(organizationId, name);
    if (result.ok) await refreshTeams(organizationId);
    return result;
  },

  async rename(team: Team, name: string): Promise<Result<Team>> {
    const result = await service().rename(team, name);
    if (result.ok) await refreshTeams(team.organizationId);
    return result;
  },

  async delete(team: Team): Promise<Result<void>> {
    const result = await repository().delete(team.id);
    if (result.ok) await refreshTeams(team.organizationId);
    return result;
  },

  async setMemberRole(teamId: string, userId: string, role: TeamRole): Promise<Result<void>> {
    const result = await repository().setMemberRole(teamId, userId, role);
    if (result.ok) await refreshTeamMembers(teamId);
    return result;
  },

  async removeMember(teamId: string, userId: string): Promise<Result<void>> {
    const result = await repository().removeMember(teamId, userId);
    if (result.ok) await refreshTeamMembers(teamId);
    return result;
  },
};
