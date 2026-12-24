import { invoke } from "@tauri-apps/api/core";

import type { ReleaseNotes } from "./bindings/release_notes";
import { fail, ok, toFailure, type Result } from "./result";

export type { ReleaseNotes };

/** Keeps the notes of an update over the restart that installs it. */
export async function saveReleaseNotes(notes: ReleaseNotes): Promise<Result<void>> {
  try {
    await invoke("save_release_notes", { ...notes });
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** The notes of the running version, if an update just installed it and the user has not closed them yet. */
export async function pendingReleaseNotes(): Promise<ReleaseNotes | null> {
  try {
    return await invoke<ReleaseNotes | null>("pending_release_notes");
  } catch {
    return null;
  }
}

export async function clearReleaseNotes(): Promise<Result<void>> {
  try {
    await invoke("clear_release_notes");
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}
