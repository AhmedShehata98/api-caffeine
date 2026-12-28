import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { useCurrentProject } from "../../project/project";
import { getPipelineService } from "../services/instance";
import type { Pipeline } from "../services/models";
import { listKey } from "../services/cache";

/** The open project's pipelines. */
export function usePipelines() {
  const projectId = useCurrentProject().data?.id;
  return useQuery<Pipeline[]>({
    queryKey: listKey(projectId ?? ""),
    queryFn: () => unwrap(getPipelineService().list(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}
