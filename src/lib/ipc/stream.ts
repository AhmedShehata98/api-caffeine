import { Channel, invoke } from "@tauri-apps/api/core";

import type {
  CallPageEvent,
  CallPageLink,
  StreamCallAnswer,
  StreamCheck,
  StreamCheckResult,
  StreamEvent,
  StreamFault,
  StreamField,
  StreamIceServer,
  StreamMapping,
  StreamPayload,
  StreamRows,
  StreamTarget,
} from "./bindings/stream";
import { fail, ok, toFailure, type Result } from "./result";

export type {
  CallPageEvent,
  CallPageLink,
  StreamCallAnswer,
  StreamCheck,
  StreamCheckResult,
  StreamCandidate,
  StreamChannelState,
  StreamCheckRule,
  StreamClosedBy,
  StreamDataChannel,
  StreamDirection,
  StreamEvent,
  StreamFault,
  StreamPracticeAct,
  StreamField,
  StreamFormat,
  StreamHandshake,
  StreamIceServer,
  StreamKind,
  StreamMapping,
  StreamPair,
  StreamPairState,
  StreamParticipant,
  StreamPayload,
  StreamPeer,
  StreamPing,
  StreamPoint,
  StreamPreview,
  StreamPreviewItem,
  StreamProblem,
  StreamProblemReason,
  StreamReply,
  StreamRow,
  StreamRowKind,
  StreamRows,
  StreamSignaling,
  StreamStatus,
  StreamStep,
  StreamStepState,
  StreamTarget,
  StreamUsage,
  StreamWaiting,
} from "./bindings/stream";

export async function call<T>(command: string, args: Record<string, unknown>): Promise<Result<T>> {
  try {
    return ok(await invoke<T>(command, args));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** `null` for either id: signed out, or no project. */
export const setStreamScope = (userId: string | null, projectId: string | null): Promise<Result<void>> =>
  call("stream_set_scope", { userId, projectId });

export const readStreamSecrets = (projectId: string, connectionId: string): Promise<Result<Record<string, string>>> =>
  call("stream_read_secrets", { projectId, connectionId });

export const writeStreamSecrets = (
  projectId: string,
  connectionId: string,
  values: Record<string, string>,
): Promise<Result<void>> => call("stream_write_secrets", { projectId, connectionId, values });

/** The variables of the active environment, with the names of the secret ones. */
export interface StreamVariables {
  values: Record<string, string>;
  secretNames: string[];
  missingSecrets: string[];
}

/** Returns the session's number. `onEvent` tells what became of it. */
export function connectStream(
  target: StreamTarget,
  variables: StreamVariables,
  onEvent: (event: StreamEvent) => void,
): Promise<Result<number>> {
  const events = new Channel<StreamEvent>();
  events.onmessage = onEvent;
  return call("stream_connect", { target, ...variables, events });
}

export const disconnectStream = (connectionId: string): Promise<Result<void>> =>
  call("stream_disconnect", { connectionId });

export const forgetStream = (connectionId: string): Promise<Result<void>> => call("stream_forget", { connectionId });

export const readStreamRows = (
  connectionId: string,
  session: number,
  after: number,
  limit: number,
): Promise<Result<StreamRows>> => call("stream_rows", { connectionId, session, after, limit });

/** One message, `raw` as it came or `pretty`. */
export async function readStreamMessage(
  connectionId: string,
  session: number,
  sequence: number,
  view: "raw" | "pretty",
): Promise<Result<string>> {
  const result = await call<ArrayBuffer>("stream_message", { connectionId, session, sequence, view });
  return result.ok ? ok(new TextDecoder().decode(result.value)) : result;
}

/** Sequence numbers of the messages that contain `text`. */
export const searchStream = (connectionId: string, session: number, text: string): Promise<Result<number[]>> =>
  call("stream_search", { connectionId, session, text });

/** Saves the session as JSON Lines through a system dialog; `false` when cancelled. */
export const exportStream = (connectionId: string, session: number, name: string): Promise<Result<boolean>> =>
  call("stream_export", { connectionId, session, name });

/** Makes one socket misbehave, as a test of the server. */
export const faultStream = (connectionId: string, session: number, participant: number, fault: StreamFault): Promise<Result<void>> =>
  call("stream_fault", { connectionId, session, participant, fault });

/** Pass or fail for each check, on what the session received so far. */
export const checkStream = (connectionId: string, session: number, checks: StreamCheck[]): Promise<Result<StreamCheckResult[]>> =>
  call("stream_check", { connectionId, session, checks });

/** Reads the kept messages again with other field paths. */
export const setStreamMapping = (connectionId: string, session: number, mapping: StreamMapping): Promise<Result<void>> =>
  call("stream_set_mapping", { connectionId, session, mapping });

/** Paths found in the newest messages, with a sample of each. */
export const suggestStreamFields = (connectionId: string, session: number): Promise<Result<StreamField[]>> =>
  call("stream_suggest_fields", { connectionId, session });

/** Sends over an open WebSocket. */
export const sendStreamMessage = (
  connectionId: string,
  session: number,
  participant: number,
  payload: StreamPayload,
  variables: StreamVariables,
): Promise<Result<void>> => call("stream_send", { connectionId, session, participant, payload, ...variables });

/** Closes an open WebSocket; the status tells how the server answered. */
export const closeStream = (
  connectionId: string,
  session: number,
  participant: number,
  code: number | null,
  reason: string,
): Promise<Result<void>> => call("stream_close", { connectionId, session, participant, code, reason });

/** Cuts an open WebSocket without a close frame. */
export const dropStream = (connectionId: string, session: number, participant: number): Promise<Result<void>> =>
  call("stream_drop", { connectionId, session, participant });

/** Takes the other side's pasted offer or answer. */
export const describeStreamPeer = (connectionId: string, session: number, text: string): Promise<Result<void>> =>
  call("stream_describe", { connectionId, session, text });

/** The STUN and TURN servers of a call, with the device's passwords filled in. */
export const callStreamServers = (target: StreamTarget, variables: StreamVariables): Promise<Result<StreamIceServer[]>> =>
  call("stream_call_servers", { target, ...variables });

/** POSTs a call's offer to the connection's address and returns the answer. */
export const callStreamOffer = (
  target: StreamTarget,
  variables: StreamVariables,
  offer: string,
): Promise<Result<StreamCallAnswer>> => call("stream_call_offer", { target, ...variables, offer });

/** Ends the WHIP or WHEP session of a call. */
export const callStreamClose = (
  target: StreamTarget,
  variables: StreamVariables,
  resource: string,
): Promise<Result<void>> => call("stream_call_close", { target, ...variables, resource });

/** Connects one participant again, while others stay connected. */
export const joinStream = (connectionId: string, session: number, participant: number): Promise<Result<void>> =>
  call("stream_join", { connectionId, session, participant });

/** Serves the browser call page of a connection; `browse` also opens it. */
export function openCallPage(
  target: StreamTarget,
  variables: StreamVariables,
  setup: string,
  browse: boolean,
  onEvent: (event: CallPageEvent) => void,
): Promise<Result<CallPageLink>> {
  const events = new Channel<CallPageEvent>();
  events.onmessage = onEvent;
  return call("stream_call_page_open", { target, ...variables, setup, browse, events });
}

export const sendCallPage = (command: string): Promise<Result<void>> => call("stream_call_page_send", { command });

export const closeCallPage = (): Promise<Result<void>> => call("stream_call_page_close", {});
