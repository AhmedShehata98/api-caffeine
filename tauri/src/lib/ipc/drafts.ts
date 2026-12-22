import { invoke } from "@tauri-apps/api/core";

import type { RecoveredDraft } from "./bindings/drafts";
import { fail, ok, toFailure, type Result } from "./result";

export type { RecoveredDraft } from "./bindings/drafts";

/** Keeps unsaved requests in a file on this device. Returns how many were stored. */
export async function saveRequestDrafts(drafts: RecoveredDraft[]): Promise<Result<number>> {
  try {
    return ok(await invoke<number>("save_request_drafts", { drafts }));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** Drafts kept earlier and never restored. A missing or damaged file means none. */
export async function pendingRequestDrafts(): Promise<RecoveredDraft[]> {
  try {
    return await invoke<RecoveredDraft[]>("pending_request_drafts");
  } catch {
    return [];
  }
}

export async function clearRequestDrafts(): Promise<Result<void>> {
  try {
    await invoke("clear_request_drafts");
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}
