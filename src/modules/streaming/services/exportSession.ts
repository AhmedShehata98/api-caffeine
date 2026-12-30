import { askConfirm } from "../../../components/dialog/dialogs";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { exportStream } from "../../../lib/ipc/stream";

/** Saves the session as JSON Lines, after saying what the file holds (FR-16). */
export async function exportSession(connectionId: string, session: number, name: string): Promise<void> {
  const agreed = await askConfirm({
    title: "Export session?",
    message: "The file holds the full content of every message kept. Secret values are masked.",
    confirmLabel: "Export",
  });
  if (!agreed) return;
  const result = await exportStream(connectionId, session, name);
  if (!result.ok) showFailure(result.failure);
  else if (result.value) useToasts.getState().show("Session exported");
}
