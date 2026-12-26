import { useQuery } from "@tanstack/react-query";

import { queryClient, unwrap } from "../../../lib/query";
import { getTeamRepository } from "./instance";
import type { Team, TeamMember } from "./models";

export const teamKeys = {
  inOrganization: (organizationId: string) => ["teams", organizationId] as const,
  members: (teamId: string) => ["team", teamId, "members"] as const,
};

export function useOrganizationTeams(organizationId: string | undefined) {
  return useQuery<Team[]>({
    queryKey: teamKeys.inOrganization(organizationId ?? ""),
    queryFn: () => unwrap(getTeamRepository().list(organizationId ?? "")),
    enabled: organizationId !== undefined,
  });
}

export function useTeamMembers(teamId: string) {
  return useQuery<TeamMember[]>({
    queryKey: teamKeys.members(teamId),
    queryFn: () => unwrap(getTeamRepository().members(teamId)),
  });
}

export const refreshTeams = (organizationId: string) =>
  queryClient.invalidateQueries({ queryKey: teamKeys.inOrganization(organizationId) });
export const refreshTeamMembers = (teamId: string) =>
  queryClient.invalidateQueries({ queryKey: teamKeys.members(teamId) });
