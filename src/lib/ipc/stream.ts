import { invoke } from "@tauri-apps/api/core";

import { fail, ok, toFailure, type Result } from "./result";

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
