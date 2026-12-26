import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getProjectRepository } from "../services/instance";
import type { ProjectMember } from "../services/models";
import { projectKeys } from "../services/cache";

export function useProjectMembers(projectId: string | undefined) {
  return useQuery<ProjectMember[]>({
    queryKey: projectKeys.members(projectId ?? ""),
    queryFn: () => unwrap(getProjectRepository().members(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}
