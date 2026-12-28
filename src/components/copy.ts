import { showFailure, useToasts } from "./toast/toast";

/** Copies text and says so; a copy with no answer looks like a dead button. */
export async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    useToasts.getState().show(done);
  } catch {
    showFailure({ kind: "unexpected", message: "Could not copy to the clipboard." });
  }
}
