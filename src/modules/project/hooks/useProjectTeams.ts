import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getProjectRepository } from "../services/instance";
import type { ProjectTeamAccess } from "../services/models";
import { projectKeys } from "../services/cache";

export function useProjectTeams(projectId: string | undefined) {
  return useQuery<ProjectTeamAccess[]>({
    queryKey: projectKeys.teams(projectId ?? ""),
    queryFn: () => unwrap(getProjectRepository().teams(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}
