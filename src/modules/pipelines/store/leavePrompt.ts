import { create } from "zustand";

import { showFailure } from "../../../components/toast/toast";
import { hasPendingDrafts, useDrafts } from "./drafts";

export const useLeavePrompt = create<{ resolve: ((leave: boolean) => void) | null }>(() => ({ resolve: null }));

export function answerLeave(leave: boolean): void {
  const { resolve } = useLeavePrompt.getState();
  useLeavePrompt.setState({ resolve: null });
  resolve?.(leave);
}

/**
 * Asked before the session ends (sign out, window close): drafts live in memory only.
 * Route changes keep them, so they do not ask.
 */
export function confirmLeavingPipelines(): Promise<boolean> {
  if (useDrafts.getState().openEditors > 0) {
    showFailure({ kind: "validation", message: "Finish or cancel the open pipeline editor first." });
    return Promise.resolve(false);
  }
  if (!hasPendingDrafts()) return Promise.resolve(true);
  // A second close request while asking means "stay" for the first.
  answerLeave(false);
  return new Promise((resolve) => useLeavePrompt.setState({ resolve }));
}
