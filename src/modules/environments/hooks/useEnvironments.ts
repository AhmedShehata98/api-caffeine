import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { useCurrentProject } from "../../project/project";
import { getEnvironmentService } from "../services/instance";
import type { Environment } from "../services/models";
import { environmentKeys, forgetMissing } from "../services/cache";

/** The open project's environments with this device's secret values attached. */
export function useEnvironments() {
  const projectId = useCurrentProject().data?.id;
  return useQuery<Environment[]>({
    queryKey: environmentKeys.list(projectId ?? ""),
    queryFn: async () => {
      const list = await unwrap(getEnvironmentService().list(projectId ?? ""));
      forgetMissing(projectId ?? "", list);
      return list;
    },
    enabled: projectId !== undefined,
  });
}
