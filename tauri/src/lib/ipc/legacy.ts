import { invoke } from "@tauri-apps/api/core";

import type { ImportReport } from "./bindings/legacy";
import { fail, ok, toFailure, type Result } from "./result";

export type { ImportReport, LegacyDraft, Skipped } from "./bindings/legacy";

/** What the first-run import did, until the user has read it. Null: nothing to tell. */
export async function legacyImportReport(): Promise<ImportReport | null> {
  try {
    return (await invoke<ImportReport | null>("legacy_import_report")) ?? null;
  } catch {
    return null;
  }
}

export async function acknowledgeLegacyImport(): Promise<Result<void>> {
  try {
    await invoke("legacy_import_acknowledge");
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}
