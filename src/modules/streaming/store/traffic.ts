import { create } from "zustand";

import { readStreamRows, type StreamRow } from "../../../lib/ipc/stream";

/** Rows of one session pulled so far. */
export interface Traffic {
  session: number;
  rows: StreamRow[];
  /** The oldest row Rust still keeps; above 1, earlier ones were dropped. */
  first: number;
}

const page = 1_000;

export const useStreamTraffic = create<{ traffic: Record<string, Traffic> }>(() => ({ traffic: {} }));

const pulling = new Set<string>();
/** Asked for while a pull was running, which may already have read its last page. */
const again = new Map<string, number>();

/** Pulls what is new, a page at a time and one pull for each connection at once. */
export async function pullRows(id: string, session: number): Promise<void> {
  if (pulling.has(id)) {
    again.set(id, session);
    return;
  }
  pulling.add(id);
  try {
    for (;;) {
      const current = useStreamTraffic.getState().traffic[id];
      const kept = current?.session === session ? current.rows : [];
      const after = kept.at(-1)?.sequence ?? 0;
      const result = await readStreamRows(id, session, after, page);
      // A failure means the session is gone; a later one pulls its own rows.
      if (!result.ok) return;
      // Dropped while waiting, to be read again from the start.
      if (useStreamTraffic.getState().traffic[id] !== current) continue;
      const { rows, first, head } = result.value;
      const all = [...kept, ...rows];
      const start = all.findIndex((r) => r.sequence >= first);
      const next: Traffic = { session, first, rows: start <= 0 ? all : all.slice(start) };
      useStreamTraffic.setState((s) => ({ traffic: { ...s.traffic, [id]: next } }));
      if (rows.length === 0 || (rows.at(-1)?.sequence ?? head) >= head) return;
    }
  } finally {
    pulling.delete(id);
    const next = again.get(id);
    again.delete(id);
    if (next !== undefined) void pullRows(id, next);
  }
}

export function dropTraffic(id: string): void {
  useStreamTraffic.setState((s) => {
    const traffic = { ...s.traffic };
    delete traffic[id];
    return { traffic };
  });
}
