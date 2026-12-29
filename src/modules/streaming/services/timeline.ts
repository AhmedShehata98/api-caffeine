import type { StreamRow } from "../../../lib/ipc/stream";
import { quietMs } from "./flow";

/** What the wave shows. */
export const windowMs = 30_000;
const buckets = 150;

export interface Mark {
  /** Position in the window, 0 to 1. */
  at: number;
  /** Height, 0 to 1. */
  size: number;
  kind: "received" | "sent" | "drop";
}

export interface Wave {
  marks: Mark[];
  /** Silences over four seconds, with where their middle is. */
  silences: { at: number; ms: number }[];
  /** Part of the window lies before the session began, from the left edge to here. */
  before: number;
}

/** The last thirty seconds before `end`. Messages that land on one spot are one mark. */
export function toWave(rows: StreamRow[], end: number): Wave {
  const start = end - windowMs;
  const place = (ms: number) => Math.min(1, Math.max(0, (ms - start) / windowMs));
  const byBucket = new Map<string, Mark>();
  const silences: Wave["silences"] = [];
  let previous: StreamRow | undefined;
  for (const row of rows) {
    if (row.atMs > end) break;
    if (previous && row.atMs - previous.atMs > quietMs && row.atMs > start) {
      silences.push({ at: place((Math.max(start, previous.atMs) + row.atMs) / 2), ms: row.atMs - previous.atMs });
    }
    previous = row;
    if (row.atMs < start || (row.kind !== "message" && row.kind !== "drop")) continue;
    const kind = row.kind === "drop" ? "drop" : row.direction;
    const bucket = Math.min(buckets - 1, Math.floor(place(row.atMs) * buckets));
    // A logarithm, so one large message does not flatten the others.
    const size = Math.min(1, 0.25 + Math.log10(1 + row.size) / 6);
    const key = `${kind}-${bucket}`;
    const kept = byBucket.get(key);
    if (!kept || kept.size < size) byBucket.set(key, { at: (bucket + 0.5) / buckets, size, kind });
  }
  if (previous && end - previous.atMs > quietMs) {
    silences.push({ at: place((Math.max(start, previous.atMs) + end) / 2), ms: end - previous.atMs });
  }
  return { marks: [...byBucket.values()], silences, before: place(0) };
}

/** The rows that had arrived by `moment`; `null` is now. */
export const rowsAt = (rows: StreamRow[], moment: number | null): StreamRow[] =>
  moment === null ? rows : rows.filter((row) => row.atMs <= moment);

/** A step back or forward from `moment`, or `null` once it reaches the end. */
export function moveMoment(moment: number | null, by: number, end: number): number | null {
  const next = Math.max(0, (moment ?? end) + by);
  return next >= end ? null : next;
}
