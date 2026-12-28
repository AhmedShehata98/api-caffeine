import { useQuery } from "@tanstack/react-query";

import { useCurrentProject } from "../../project/project";
import type { McpServer } from "../services/models";
import { listKey, loadServers } from "../services/cache";

/** The open project's servers. */
export function useMcpServers() {
  const projectId = useCurrentProject().data?.id;
  return useQuery<McpServer[]>({
    queryKey: listKey(projectId ?? ""),
    queryFn: () => loadServers(projectId ?? ""),
    enabled: projectId !== undefined,
  });
}
