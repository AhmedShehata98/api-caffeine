import { invoke } from "@tauri-apps/api/core";

import type { LastSelection } from "./bindings/selection";
import type { SelectionKey } from "./bindings/selection";
import { fail, ok, toFailure, type Result } from "./result";

/** What the user had open last time. A missing file means nothing. */
export async function getLastSelection(): Promise<LastSelection> {
  try {
    return await invoke<LastSelection>("get_last_selection");
  } catch {
    return { organizationId: null, projectId: null };
  }
}

export async function setLastSelection(key: SelectionKey, id: string | null): Promise<Result<void>> {
  try {
    await invoke("set_last_selection", { key, id });
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}
