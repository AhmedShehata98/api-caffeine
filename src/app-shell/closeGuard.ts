import { getCurrentWindow } from "@tauri-apps/api/window";

import { confirmLeavingSession } from "./unsavedWork";

interface CloseRequest {
  preventDefault(): void;
}

let asking = false;

/**
 * Closing the window asks first when requests, environments or pipelines have unsaved edits, or a
 * pipeline editor is open.
 * Rust ends every MCP session (5 s limit) when the app exits, after this lets the close through.
 */
export async function onCloseRequested(
  event: CloseRequest,
  confirm: () => Promise<boolean> = confirmLeavingSession,
  destroy: () => Promise<void> = () => getCurrentWindow().destroy(),
): Promise<void> {
  event.preventDefault();
  // The question is already on screen.
  if (asking) return;
  asking = true;
  try {
    // `destroy` skips this listener, so the close cannot loop.
    if (await confirm()) await destroy();
  } finally {
    asking = false;
  }
}

export function installCloseGuard(): void {
  void getCurrentWindow().onCloseRequested((event) => onCloseRequested(event));
}
