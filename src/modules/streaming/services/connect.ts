import { showFailure } from "../../../components/toast/toast";
import { connectStream, disconnectStream, forgetStream, type StreamEvent } from "../../../lib/ipc/stream";
import { getSessionStore } from "../../auth/auth";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import { useStreamDrafts } from "../store/drafts";
import { useStreamSessions, type Session } from "../store/sessions";
import { dropTraffic } from "../store/traffic";
import { isVariableReference, secretFields, type ConnectionDraft } from "./models";
import { ensureStreamScope } from "./scope";

let attempts = 0;

function update(id: string, attempt: number, change: (session: Session) => Partial<Session>): void {
  useStreamSessions.setState((s) => {
    const current = s.sessions[id];
    if (current?.attempt !== attempt) return s;
    return { sessions: { ...s.sessions, [id]: { ...current, ...change(current) } } };
  });
}

function onEvent(id: string, attempt: number, event: StreamEvent): void {
  const lastAt = Date.now();
  if (event.type === "status") {
    update(id, attempt, () => ({ number: event.session, status: event.status, lastAt }));
  } else {
    const { session: number, head, sent, received } = event;
    update(id, attempt, () => ({ number, head, sent, received, lastAt }));
  }
}

/** Listed secrets, and whatever else was typed into a secret field, so Rust masks it. */
function secretKeysOf(draft: ConnectionDraft): string[] {
  const typed = secretFields(draft)
    .filter((f) => f.value !== "" && !isVariableReference(f.value))
    .map((f) => f.key);
  return [...new Set([...draft.secretKeys, ...typed])];
}

export async function connect(id: string): Promise<void> {
  const open = useStreamDrafts.getState().open[id];
  if (!open) return;
  const { draft, projectId, saved } = open;
  const attempt = ++attempts;
  const session: Session = {
    attempt,
    projectId,
    name: draft.name,
    number: null,
    status: { state: "connecting" },
    head: 0,
    sent: 0,
    received: 0,
    lastAt: Date.now(),
    startedAt: Date.now(),
    applied: draft,
    saved: saved !== null,
  };
  dropTraffic(id);
  useStreamSessions.setState((s) => ({ sessions: { ...s.sessions, [id]: session } }));

  await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, projectId);
  // Cancelled, or connected again, while waiting.
  if (useStreamSessions.getState().sessions[id]?.attempt !== attempt) return;
  const target = {
    id,
    projectId,
    secretKeys: secretKeysOf(draft),
    mapping: draft.mapping,
    kind: { type: "sse" as const, request: draft.request, reconnect: draft.reconnect },
  };
  const result = await connectStream(target, activeEnvironmentSnapshot(projectId), (e) => onEvent(id, attempt, e));
  if (result.ok) {
    update(id, attempt, () => ({ number: result.value }));
  } else {
    closeSession(id);
    showFailure(result.failure);
  }
}

/** Ends the connection and keeps its messages. */
export async function disconnect(id: string): Promise<void> {
  const session = useStreamSessions.getState().sessions[id];
  if (!session) return;
  // Not started yet: there is nothing in Rust to end.
  if (session.number === null) {
    closeSession(id);
    return;
  }
  const result = await disconnectStream(id);
  if (!result.ok) showFailure(result.failure);
}

function removeSession(id: string): void {
  useStreamSessions.setState((s) => {
    const sessions = { ...s.sessions };
    delete sessions[id];
    return { sessions };
  });
  dropTraffic(id);
}

/** Ends the connection and drops its messages. */
export function closeSession(id: string): void {
  if (!useStreamSessions.getState().sessions[id]) return;
  removeSession(id);
  void forgetStream(id);
}
