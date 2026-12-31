import { setStreamScope } from "../../../lib/ipc/stream";

let current: string | undefined;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Tells Rust which account and project are open. Setting a scope ends its sessions, so it
 * is sent only on a change. Resolves when the scope is in place.
 */
export function ensureStreamScope(userId: string | null, projectId: string | null): Promise<unknown> {
  const next = `${userId}/${projectId}`;
  if (next !== current) {
    current = next;
    queue = queue.then(async () => {
      const result = await setStreamScope(userId, projectId);
      // Try again the next time.
      if (!result.ok && current === next) current = undefined;
    });
  }
  return queue;
}
