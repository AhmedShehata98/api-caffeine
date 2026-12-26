import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getTeamRepository } from "../services/instance";
import type { TeamMember } from "../services/models";
import { teamKeys } from "../services/cache";

export function useTeamMembers(teamId: string) {
  return useQuery<TeamMember[]>({
    queryKey: teamKeys.members(teamId),
    queryFn: () => unwrap(getTeamRepository().members(teamId)),
  });
}
