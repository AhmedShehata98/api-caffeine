import { showFailure } from "../../../components/toast/toast";
import {
  closeStream,
  connectStream,
  disconnectStream,
  dropStream,
  forgetStream,
  sendStreamMessage,
  type StreamEvent,
  type StreamPayload,
} from "../../../lib/ipc/stream";
import type { Result } from "../../../lib/ipc/result";
import { getSessionStore } from "../../auth/auth";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import { useStreamDrafts } from "../store/drafts";
import { useStreamSessions, type Session } from "../store/sessions";
import { dropTraffic } from "../store/traffic";
import {
  defaultCloseCode,
  isVariableReference,
  secretFields,
  subprotocolList,
  type ConnectionDraft,
  type SavedMessage,
} from "./models";
import { toPayload } from "./payload";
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

/** The messages to send on connect, or `null` after saying which one cannot be sent. */
function onConnectPayloads(messages: SavedMessage[]): StreamPayload[] | null {
  const payloads: StreamPayload[] = [];
  for (const { name, format, text } of messages.filter((m) => m.onConnect)) {
    const payload = toPayload(format, text);
    if (!payload.ok) {
      showFailure({ ...payload.failure, message: `"${name}" cannot be sent on connect. ${payload.failure.message}` });
      return null;
    }
    payloads.push(payload.value);
  }
  return payloads;
}

/** What only a WebSocket is told when it connects. */
function webSocketKind(draft: ConnectionDraft, onConnect: StreamPayload[]) {
  const { request, reconnect, pingSeconds, pingText, maxMessageMb } = draft;
  return {
    type: "webSocket" as const,
    request,
    reconnect,
    subprotocols: subprotocolList(draft.subprotocols),
    onConnect,
    ping: pingSeconds > 0 ? { everyMs: pingSeconds * 1000, message: pingText.trim() === "" ? null : pingText } : null,
    maxMessageBytes: maxMessageMb * 1024 * 1024,
  };
}

export async function connect(id: string): Promise<void> {
  const open = useStreamDrafts.getState().open[id];
  if (!open) return;
  const { draft, projectId, protocol, saved } = open;
  const onConnect = protocol === "websocket" ? onConnectPayloads(draft.messages) : [];
  if (!onConnect) return;
  const attempt = ++attempts;
  const session: Session = {
    attempt,
    projectId,
    protocol,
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
    kind:
      protocol === "websocket"
        ? webSocketKind(draft, onConnect)
        : { type: "sse" as const, request: draft.request, reconnect: draft.reconnect },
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
  const code = useStreamDrafts.getState().open[id]?.draft.closeCode ?? defaultCloseCode;
  if (session.protocol === "websocket" && session.status.state === "live" && code !== defaultCloseCode) {
    const closed = await closeStream(id, session.number, code, "");
    // A code that cannot be sent still ends the connection, below.
    if (closed.ok) return;
    showFailure(closed.failure);
  }
  const result = await disconnectStream(id);
  if (!result.ok) showFailure(result.failure);
}

/** The number Rust knows the open session by. */
const numberOf = (id: string): number => useStreamSessions.getState().sessions[id]?.number ?? 0;

/** Variables in the message take their values of this moment. */
export const sendMessage = (id: string, payload: StreamPayload): Promise<Result<void>> => {
  const projectId = useStreamSessions.getState().sessions[id]?.projectId ?? "";
  return sendStreamMessage(id, numberOf(id), payload, activeEnvironmentSnapshot(projectId));
};

/** Closes a WebSocket with this code; how the server answered shows in the status. */
export const closeWith = (id: string, code: number, reason: string): Promise<Result<void>> =>
  closeStream(id, numberOf(id), code, reason);

/** Cuts a WebSocket without a close frame. */
export async function drop(id: string): Promise<void> {
  const result = await dropStream(id, numberOf(id));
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
