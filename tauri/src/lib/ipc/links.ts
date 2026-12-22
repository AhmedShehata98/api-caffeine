import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { fail, ok, toFailure, type Result } from "./result";

export async function takePendingLinks(): Promise<string[]> {
  return invoke<string[]>("take_pending_links");
}

/** Opens a web page in the system browser. Rust only allows https (and local http). */
export async function openExternal(url: string): Promise<Result<void>> {
  try {
    await invoke("open_external", { url });
    return ok(undefined);
  } catch (error) {
    return fail(toFailure(error));
  }
}

type LinkHandler = (url: URL) => void | Promise<void>;

const handlers = new Set<LinkHandler>();

/** Several modules can listen (sign-in callbacks, invitations). */
export function subscribeLinks(handler: LinkHandler): () => void {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

export function dispatchLink(raw: string): void {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return;
  }
  for (const handler of handlers) void handler(url);
}

async function drain(): Promise<void> {
  for (const raw of await takePendingLinks()) dispatchLink(raw);
}

/** Starts delivering OS links, including the one that launched the app. */
export async function startLinkBus(): Promise<() => void> {
  const stop = await listen("deep-link-available", () => void drain());
  await drain();
  return stop;
}
