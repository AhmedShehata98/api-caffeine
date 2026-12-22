import { getCurrentWindow } from "@tauri-apps/api/window";

import { confirmLeavingPipelines } from "../modules/pipelines/pipelines";

interface CloseRequest {
  preventDefault(): void;
}

/**
 * Closing the window asks first when pipeline edits are unsaved or an editor is open.
 * Rust ends every MCP session (5 s limit) when the app exits, after this lets the close through.
 */
export async function onCloseRequested(
  event: CloseRequest,
  confirm: () => Promise<boolean> = confirmLeavingPipelines,
  destroy: () => Promise<void> = () => getCurrentWindow().destroy(),
): Promise<void> {
  event.preventDefault();
  // `destroy` skips this listener, so the close cannot loop.
  if (await confirm()) await destroy();
}

export function installCloseGuard(): void {
  void getCurrentWindow().onCloseRequested((event) => onCloseRequested(event));
}
