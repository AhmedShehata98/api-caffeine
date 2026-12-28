import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { useSession } from "../../auth/auth";
import { useOrganizationSelection } from "../../organization/organization";
import { getProjectRepository } from "../services/instance";
import type { Project } from "../services/models";
import { useProjectSelection } from "../store/selection";
import { projectKeys } from "../services/cache";

/** The chosen project, else the organization's first one, else any the user can read. */
export function useCurrentProject() {
  const user = useSession();
  const organizationId = useOrganizationSelection((s) => s.selectedId);
  const projectId = useProjectSelection((s) => s.selectedId);
  const organizationReady = useOrganizationSelection((s) => s.ready);
  const projectReady = useProjectSelection((s) => s.ready);
  const ready = organizationReady && projectReady;
  return useQuery<Project>({
    queryKey: [...projectKeys.current, user?.id ?? null, organizationId, projectId],
    queryFn: () => unwrap(getProjectRepository().loadDefault({ organizationId, projectId })),
    enabled: user !== null && ready,
  });
}
