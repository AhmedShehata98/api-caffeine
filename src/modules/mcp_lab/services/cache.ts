import { queryClient, unwrap } from "../../../lib/query";
import { showFailure } from "../../../components/toast/toast";
import { useConnections } from "../store/connections";
import { getMcpServerRepository } from "./instance";
import type { McpServer } from "./models";

export const listKey = (projectId: string) => ["mcp-servers", projectId] as const;

/** A successful list is the truth about which servers exist, so the others close. */
export async function loadServers(projectId: string): Promise<McpServer[]> {
  const servers = await unwrap(getMcpServerRepository().list(projectId));
  const retained = await useConnections.getState().retain(
    projectId,
    servers.map((s) => s.id),
  );
  if (!retained.ok) showFailure(retained.failure);
  return servers;
}

export function refreshMcpServers(projectId: string): Promise<void> {
  void queryClient.invalidateQueries({ queryKey: ["mcp-inspect"] });
  return queryClient.invalidateQueries({ queryKey: listKey(projectId) });
}

/** Re-reads the list even when no screen shows it, to notice lost access. */
export function checkMcpServers(projectId: string): void {
  void queryClient
    .fetchQuery({ queryKey: listKey(projectId), queryFn: () => loadServers(projectId), staleTime: 0 })
    .catch(() => undefined);
}
