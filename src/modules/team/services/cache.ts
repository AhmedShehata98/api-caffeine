import { queryClient } from "../../../lib/query";

export const teamKeys = {
  inOrganization: (organizationId: string) => ["teams", organizationId] as const,
  members: (teamId: string) => ["team", teamId, "members"] as const,
};

export const refreshTeams = (organizationId: string) =>
  queryClient.invalidateQueries({ queryKey: teamKeys.inOrganization(organizationId) });

export const refreshTeamMembers = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: teamKeys.members(teamId) });
