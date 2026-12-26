import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getTeamRepository } from "../services/instance";
import type { Team } from "../services/models";
import { teamKeys } from "../services/cache";

export function useOrganizationTeams(organizationId: string | undefined) {
  return useQuery<Team[]>({
    queryKey: teamKeys.inOrganization(organizationId ?? ""),
    queryFn: () => unwrap(getTeamRepository().list(organizationId ?? "")),
    enabled: organizationId !== undefined,
  });
}
