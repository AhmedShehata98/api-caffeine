import { useEffect } from "react";

import { useSession, userLabel } from "../../auth/auth";
import { connectProjectRealtime } from "../services/realtime";
import { useCurrentProject } from "../hooks/useCurrentProject";

/** Keeps the live channel open for the current project while someone is signed in. Renders nothing. */
export function ProjectLiveHost() {
  const user = useSession();
  const projectId = useCurrentProject().data?.id;
  const userId = user?.id;
  const name = user ? (userLabel(user) ?? "Unnamed") : null;
  const avatarUrl = user?.avatarUrl ?? null;

  useEffect(() => {
    if (!projectId || !userId || name === null) return undefined;
    return connectProjectRealtime(projectId, { userId, name, avatarUrl, item: null });
  }, [projectId, userId, name, avatarUrl]);

  return null;
}
