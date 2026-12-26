import type { LegacyDraft } from "../../../lib/ipc/legacy";
import type { RecoveredDraft } from "../../../lib/ipc/drafts";
import { toSavedRequest } from "../../requests/requests";

/** The old app stored unsaved requests as database rows. One that cannot be read is dropped. */
export function draftsFromLegacy(legacy: LegacyDraft[]): { drafts: RecoveredDraft[]; dropped: number } {
  const drafts: RecoveredDraft[] = [];
  for (const item of legacy) {
    try {
      const { draft } = toSavedRequest({ id: "draft", collection_id: "draft", ...item.row, name: item.name });
      drafts.push({ name: item.name, draft });
    } catch {
      // Counted below.
    }
  }
  return { drafts, dropped: legacy.length - drafts.length };
}
