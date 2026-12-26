import { useEffect } from "react";

import { useSession } from "../../auth/auth";
import { useCurrentProject } from "../../project/project";
import { useConnections } from "../store/connections";
import { useLabPreferences } from "../store/preferences";
import { checkMcpServers } from "../services/cache";

const accessCheckMs = 60_000;

/**
 * Ties MCP sessions to the signed-in account and open project, wherever the
 * user is in the app. Shows nothing. Port of `mcpLifecycleProvider`.
 */
export function McpLabHost() {
  const userId = useSession()?.id ?? null;
  const project = useCurrentProject();
  const projectId = project.isError ? null : (project.data?.id ?? null);
  const setScope = useConnections((s) => s.setScope);
  const readyProjectId = useConnections((s) => s.readyProjectId);
  const open = useConnections((s) => Object.keys(s.connections).length > 0);

  useEffect(() => {
    void useLabPreferences.getState().load();
  }, []);

  useEffect(() => {
    const scoped = userId !== null && projectId !== null;
    void setScope(scoped ? userId : null, scoped ? projectId : null);
    return () => void setScope(null, null);
  }, [userId, projectId, setScope]);

  useEffect(() => {
    if (!open || readyProjectId === null) return undefined;
    const timer = setInterval(() => checkMcpServers(readyProjectId), accessCheckMs);
    return () => clearInterval(timer);
  }, [open, readyProjectId]);

  return null;
}
