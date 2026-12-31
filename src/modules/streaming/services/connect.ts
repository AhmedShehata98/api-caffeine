import { askConfirm } from "../../../components/dialog/dialogs";
import { showFailure } from "../../../components/toast/toast";
import {
  closeStream,
  connectStream,
  describeStreamPeer,
  disconnectStream,
  dropStream,
  forgetStream,
  joinStream,
  sendStreamMessage,
  type StreamEvent,
  type StreamPayload,
  type StreamTarget,
} from "../../../lib/ipc/stream";
import type { Failure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import { getSessionStore } from "../../auth/auth";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import { useSettingsStore } from "../../settings/settings";
import { useStreamDrafts, type OpenConnection } from "../store/drafts";
import { isOpen, overallStatus, useStreamSessions, type Session } from "../store/sessions";
import { dropTraffic } from "../store/traffic";
import {
  defaultCloseCode,
  isSecretVariable,
  isVariableReference,
  participantName,
  secretFields,
  subprotocolList,
  type ConnectionDraft,
  type SavedMessage,
} from "./models";
import { toMessagePayload } from "./payload";
import { emptyPeer, peerKind } from "./peer";
import { ensureStreamScope } from "./scope";
import { withStep } from "./script";

let attempts = 0;

function update(id: string, attempt: number, change: (session: Session) => Partial<Session>): void {
  useStreamSessions.setState((s) => {
    const current = s.sessions[id];
    if (current?.attempt !== attempt) return s;
    return { sessions: { ...s.sessions, [id]: { ...current, ...change(current) } } };
  });
}

/** How many seconds of the way's numbers are kept. */
const keptSamples = 120;

function onEvent(id: string, attempt: number, event: StreamEvent): void {
  const lastAt = Date.now();
  if (event.type === "peer") {
    const { session: number, peer } = event;
    const sample = { at: lastAt, rttMs: peer.rttMs, sent: peer.bytesSent, received: peer.bytesReceived };
    update(id, attempt, (current) => ({
      number,
      peer,
      samples: peer.rttMs === null ? current.samples : [...current.samples.slice(1 - keptSamples), sample],
    }));
  } else if (event.type === "status") {
    update(id, attempt, (current) => {
      const statuses = current.statuses.slice();
      statuses[event.participant] = event.status;
      const steppedAt = current.steppedAt ?? (event.status.state === "live" ? lastAt : null);
      return { number: event.session, statuses, status: overallStatus(statuses), lastAt, steppedAt };
    });
  } else if (event.type === "tick") {
    const { session: number, head, sent, received } = event;
    update(id, attempt, () => ({ number, head, sent, received, lastAt }));
  }
}

/** Listed secrets, and whatever else was typed into a secret field, so Rust masks it. */
export function secretKeysOf(draft: ConnectionDraft): string[] {
  const typed = secretFields(draft)
    .filter((f) => f.value !== "" && !isVariableReference(f.value))
    .map((f) => f.key);
  return [...new Set([...draft.secretKeys, ...typed])];
}

/** The messages to send on connect, or `null` after saying which one cannot be sent. */
function onConnectPayloads(messages: SavedMessage[], socketIo: boolean): StreamPayload[] | null {
  const payloads: StreamPayload[] = [];
  for (const message of messages.filter((m) => m.onConnect)) {
    const { name } = message;
    const payload = toMessagePayload(message, socketIo);
    if (!payload.ok) {
      showFailure({ ...payload.failure, message: `"${name}" cannot be sent on connect. ${payload.failure.message}` });
      return null;
    }
    payloads.push(payload.value);
  }
  return payloads;
}

/** Each participant's name and own variables, with which of them are secret. */
function participantsOf({ participants, secretKeys }: ConnectionDraft) {
  return participants.map((participant, index) => {
    const rows = participant.variables.filter((r) => r.enabled && r.key.trim() !== "");
    return {
      name: participantName(participant, index),
      variables: Object.fromEntries(rows.map((r) => [r.key.trim(), r.value])),
      secretNames: rows.map((r) => r.key.trim()).filter((name) => isSecretVariable(participant.id, name, secretKeys)),
    };
  });
}

/** What only a WebSocket is told when it connects. */
function webSocketKind(draft: ConnectionDraft, onConnect: StreamPayload[]) {
  const { request, reconnect, pingSeconds, pingText, maxMessageMb, socketio } = draft;
  return {
    type: "webSocket" as const,
    request,
    reconnect,
    subprotocols: subprotocolList(draft.subprotocols),
    onConnect,
    participants: participantsOf(draft),
    ping: pingSeconds > 0 ? { everyMs: pingSeconds * 1000, message: pingText.trim() === "" ? null : pingText } : null,
    maxMessageBytes: maxMessageMb * 1024 * 1024,
    ...(socketio
      ? {
          socketio: {
            namespace: socketio.namespace,
            path: socketio.path,
            transport: socketio.transport,
            auth: socketio.auth,
            ackTimeoutMs: socketio.ackSeconds * 1000,
          },
        }
      : {}),
  };
}

/** WebRTC does not go through an HTTP proxy, which the user is told before it goes past one. */
async function peerMayConnect(): Promise<boolean> {
  if (!useSettingsStore.getState().settings.proxyUrl?.trim()) return true;
  return askConfirm({
    title: "Connect past the proxy?",
    message:
      "WebRTC sends data straight to the other side, not through the proxy set in Settings, and shows it this computer's network addresses.",
    confirmLabel: "Connect",
  });
}

type Kind = StreamTarget["kind"];

/** What Rust is given to connect, or to ask a model server with. */
export const streamTarget = (id: string, open: OpenConnection, kind: Kind): StreamTarget => ({
  id,
  projectId: open.projectId,
  secretKeys: secretKeysOf(open.draft),
  mapping: open.draft.mapping,
  kind,
});

/**
 * Starts the connection's session, in place of the one before. `listen` hears its events
 * for as long as it is the current one. Returns why nothing was tried, if so.
 */
export async function openSession(
  id: string,
  open: OpenConnection,
  kind: Kind,
  listen?: (event: StreamEvent) => void,
): Promise<Failure | null> {
  const { draft, projectId, protocol, saved } = open;
  const attempt = ++attempts;
  const session: Session = {
    attempt,
    projectId,
    protocol,
    name: draft.name,
    number: null,
    status: { state: "connecting" },
    statuses: Array.from(
      { length: protocol === "websocket" ? Math.max(1, draft.participants.length) : 1 },
      () => ({ state: "connecting" as const }),
    ),
    head: 0,
    sent: 0,
    received: 0,
    lastAt: Date.now(),
    startedAt: Date.now(),
    applied: draft,
    saved: saved !== null,
    steps: [],
    steppedAt: null,
    peer: null,
    samples: [],
  };
  dropTraffic(id);
  useStreamSessions.setState((s) => ({ sessions: { ...s.sessions, [id]: session } }));

  const isCurrent = () => useStreamSessions.getState().sessions[id]?.attempt === attempt;
  await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, projectId);
  // Cancelled, or connected again, while waiting.
  if (!isCurrent()) return null;
  const target = streamTarget(id, open, kind);
  const result = await connectStream(target, activeEnvironmentSnapshot(projectId), (event) => {
    if (!isCurrent()) return;
    onEvent(id, attempt, event);
    listen?.(event);
  });
  if (result.ok) {
    update(id, attempt, () => ({ number: result.value }));
    return null;
  }
  closeSession(id);
  return result.failure;
}

export async function connect(id: string): Promise<void> {
  const open = useStreamDrafts.getState().open[id];
  if (!open) return;
  const { draft, protocol } = open;
  const onConnect = protocol === "websocket" ? onConnectPayloads(draft.messages, draft.socketio !== null) : [];
  if (!onConnect) return;
  if (protocol === "webrtc" && !(await peerMayConnect())) return;
  const kind =
    protocol === "webrtc"
      ? peerKind(draft.peer ?? emptyPeer(), draft.request)
      : protocol === "websocket"
        ? webSocketKind(draft, onConnect)
        : { type: "sse" as const, request: draft.request, reconnect: draft.reconnect };
  const failure = await openSession(id, open, kind);
  if (failure) showFailure(failure);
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
  const code = closeCodeOf(id);
  if (session.protocol === "websocket" && session.status.state === "live" && code !== defaultCloseCode) {
    const closed = await closeWith(id, code, "");
    // A code that cannot be sent still ends the connection, below.
    if (closed.ok) return;
    showFailure(closed.failure);
  }
  const result = await disconnectStream(id);
  if (!result.ok) showFailure(result.failure);
}

const closeCodeOf = (id: string): number => useStreamDrafts.getState().open[id]?.draft.closeCode ?? defaultCloseCode;

/** The number Rust knows the open session by. */
const numberOf = (id: string): number => useStreamSessions.getState().sessions[id]?.number ?? 0;

/** The participants that are connected, or trying to be. */
const openParticipants = (id: string): number[] =>
  (useStreamSessions.getState().sessions[id]?.statuses ?? []).flatMap((status, i) => (isOpen(status) ? [i] : []));

/** The other side's pasted offer or answer. */
export const describePeer = (id: string, text: string): Promise<Result<void>> =>
  describeStreamPeer(id, numberOf(id), text);

/** Variables in the message take their values of this moment. */
export const sendMessage = async (id: string, participant: number, payload: StreamPayload): Promise<Result<void>> => {
  const session = useStreamSessions.getState().sessions[id];
  const at = Date.now();
  const variables = activeEnvironmentSnapshot(session?.projectId ?? "");
  const result = await sendStreamMessage(id, numberOf(id), participant, payload, variables);
  if (result.ok && session) {
    update(id, session.attempt, (now) => ({ steps: withStep(now.steps, now.steppedAt, at, participant, payload), steppedAt: at }));
  }
  return result;
};

/** Closes every open socket with this code; how the server answered shows in the status. */
export async function closeWith(id: string, code: number, reason: string): Promise<Result<void>> {
  const results = await Promise.all(
    openParticipants(id).map((participant) => closeStream(id, numberOf(id), participant, code, reason)),
  );
  return results.find((r) => !r.ok) ?? { ok: true, value: undefined };
}

/** Cuts every open socket without a close frame. */
export async function drop(id: string): Promise<void> {
  const results = await Promise.all(openParticipants(id).map((participant) => dropStream(id, numberOf(id), participant)));
  const failed = results.find((r) => !r.ok);
  if (failed && !failed.ok) showFailure(failed.failure);
}

/** Cuts one participant's socket without a close frame; the others stay, so it can join again. */
export async function dropOne(id: string, participant: number): Promise<void> {
  const result = await dropStream(id, numberOf(id), participant);
  if (!result.ok) showFailure(result.failure);
}

/** Ends one participant's socket; the others stay. */
export async function leave(id: string, participant: number): Promise<void> {
  const result = await closeStream(id, numberOf(id), participant, closeCodeOf(id), "");
  if (!result.ok) showFailure(result.failure);
}

export async function join(id: string, participant: number): Promise<void> {
  const result = await joinStream(id, numberOf(id), participant);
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
