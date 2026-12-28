import { create } from "zustand";

import { clearRequestDrafts, pendingRequestDrafts, saveRequestDrafts, type RecoveredDraft } from "../../../lib/ipc/drafts";
import type { Result } from "../../../lib/ipc/result";
import { isDirty } from "../services/models";
import { useRequestTabs } from "./tabs";

/** Unsaved requests kept on this device after access to a project was lost. */
export const useRecoveredDrafts = create<{ drafts: RecoveredDraft[] }>(() => ({ drafts: [] }));

export async function loadRecoveredDrafts(): Promise<void> {
  useRecoveredDrafts.setState({ drafts: await pendingRequestDrafts() });
}

/**
 * Stores every request tab with unsaved edits on this device. Port of `RequestDraftRecovery.saveUnsaved`.
 * A failure is returned, never swallowed: the caller must not close tabs it could not keep.
 */
export async function keepUnsavedTabs(): Promise<Result<number>> {
  const dirty = useRequestTabs.getState().tabs.filter(isDirty);
  const result = await saveRequestDrafts(dirty.map((tab) => ({ name: tab.name, draft: tab.draft })));
  if (result.ok) await loadRecoveredDrafts();
  return result;
}

/** Opens the kept drafts as new tabs and forgets them. */
export async function restoreRecoveredDrafts(): Promise<Result<void>> {
  const { drafts } = useRecoveredDrafts.getState();
  const cleared = await clearRequestDrafts();
  if (!cleared.ok) return cleared;
  for (const d of drafts) useRequestTabs.getState().openDraft(d.draft, d.name);
  useRecoveredDrafts.setState({ drafts: [] });
  return cleared;
}
