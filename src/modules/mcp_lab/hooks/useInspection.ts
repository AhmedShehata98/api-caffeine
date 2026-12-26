import { useQuery } from "@tanstack/react-query";

import { inspectMcpServer, type McpInspection } from "../../../lib/ipc/mcp";
import { unwrap } from "../../../lib/query";
import type { McpServer } from "../services/models";

/** The server's target with this device's secrets masked. */
export function useInspection(server: McpServer) {
  return useQuery<McpInspection>({
    queryKey: ["mcp-inspect", server.projectId, server.id, server.draft],
    queryFn: () =>
      unwrap(inspectMcpServer({ id: server.id, projectId: server.projectId, draft: server.draft })),
  });
}
