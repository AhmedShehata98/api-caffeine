import { invoke } from "@tauri-apps/api/core";

import type { AppSettings } from "./bindings/settings";
import { fail, ok, toFailure, type Result } from "./result";

/** Typed wrappers: components never call `invoke` directly. */
export async function getSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("get_settings");
}

export async function updateSettings(settings: AppSettings): Promise<Result<AppSettings>> {
  try {
    return ok(await invoke<AppSettings>("update_settings", { settings }));
  } catch (error) {
    return fail(toFailure(error));
  }
}
