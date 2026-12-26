import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getProjectRepository } from "../services/instance";
import type { ProjectRole } from "../services/models";
import { projectKeys } from "../services/cache";
import { useCurrentProject } from "./useCurrentProject";

export function useCurrentProjectRole() {
  const project = useCurrentProject();
  const id = project.data?.id;
  return useQuery<ProjectRole | null>({
    queryKey: projectKeys.role(id ?? ""),
    queryFn: () => unwrap(getProjectRepository().roleOf(id ?? "")),
    enabled: id !== undefined,
  });
}
