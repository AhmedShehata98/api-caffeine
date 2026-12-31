import { useEffect } from "react";

import { useToasts } from "../../../components/toast/toast";

import { useSessionStore } from "../../auth/auth";
import { useCurrentProject } from "../../project/project";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { closeSession } from "../services/connect";
import { ensureStreamScope } from "../services/scope";
import { useStreamSessions } from "../store/sessions";

/**
 * Keeps Rust's scope in step with the open account and project, and closes a connection
 * whose saved row is gone. Shows nothing.
 */
export function StreamingHost() {
  const userId = useSessionStore((s) => s.session.user?.id) ?? null;
  const projectId = useCurrentProject().data?.id ?? null;
  useEffect(() => {
    void ensureStreamScope(userId, projectId);
  }, [userId, projectId]);

  const { data } = useStreamConnections();
  const sessions = useStreamSessions((s) => s.sessions);
  useEffect(() => {
    if (!data) return;
    for (const [id, session] of Object.entries(sessions)) {
      if (session.projectId !== projectId) continue;
      const listed = data.some((c) => c.id === id);
      // A connection saved after it was connected counts as saved from then on.
      if (listed && !session.saved) {
        useStreamSessions.setState((s) => ({ sessions: { ...s.sessions, [id]: { ...session, saved: true } } }));
      } else if (!listed && session.saved) {
        closeSession(id);
        useToasts.getState().show(`"${session.name}" was deleted, so its connection was closed.`);
      }
    }
  }, [data, sessions, projectId]);
  return null;
}
