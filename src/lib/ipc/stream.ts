import { Channel, invoke } from "@tauri-apps/api/core";

import type { StreamEvent, StreamRows, StreamTarget } from "./bindings/stream";
import { fail, ok, toFailure, type Result } from "./result";

export type {
  StreamClosedBy,
  StreamDirection,
  StreamEvent,
  StreamHandshake,
  StreamKind,
  StreamProblem,
  StreamProblemReason,
  StreamReply,
  StreamRow,
  StreamRowKind,
  StreamRows,
  StreamStatus,
  StreamTarget,
} from "./bindings/stream";

async function call<T>(command: string, args: Record<string, unknown>): Promise<Result<T>> {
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
