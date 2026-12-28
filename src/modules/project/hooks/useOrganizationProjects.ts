import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getProjectRepository } from "../services/instance";
import type { Project } from "../services/models";
import { projectKeys } from "../services/cache";

export function useOrganizationProjects(organizationId: string | undefined) {
  return useQuery<Project[]>({
    queryKey: projectKeys.inOrganization(organizationId ?? ""),
    queryFn: () => unwrap(getProjectRepository().list(organizationId ?? "")),
    enabled: organizationId !== undefined,
  });
}
