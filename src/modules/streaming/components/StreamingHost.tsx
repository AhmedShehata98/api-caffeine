import { useEffect } from "react";

import { useSessionStore } from "../../auth/auth";
import { useCurrentProject } from "../../project/project";
import { ensureStreamScope } from "../services/scope";

/** Keeps Rust's scope in step with the open account and project. Shows nothing. */
export function StreamingHost() {
  const userId = useSessionStore((s) => s.session.user?.id) ?? null;
  const projectId = useCurrentProject().data?.id ?? null;
  useEffect(() => {
    void ensureStreamScope(userId, projectId);
  }, [userId, projectId]);
  return null;
}
