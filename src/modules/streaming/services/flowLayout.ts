import type { StreamRow } from "../../../lib/ipc/stream";
import { duration, type Delivery } from "./delivery";
import { ackText, type FlowItem } from "./flow";

const noteHeight = 28;
const plainHeight = 26;
export const arrowHeight = 44;
/** A row whose message also came back somewhere. */
const exchangeHeight = 62;
export const hopHeight = 16;

/** The server's lane is second, after the first participant's. */
export const serverLane = 1;
export const laneOf = (participant: number): number => (participant === 0 ? 0 : participant + 1);

/** An arrow back from the server: a copy of the message, or the answer to it. */
export interface Hop {
  participant: number;
  state: "delivered" | "waiting" | "failed";
  label: string;
  /** Its line below the sent arrow, counted on each side of the server apart. */
  level: number;
}

/** What came back of one sent message. */
export function hopsOf(
  row: StreamRow,
  copies: ReadonlyMap<number, StreamRow> | undefined,
  deliveries: Delivery[] = [],
  answer?: StreamRow,
): Hop[] {
  const back: Omit<Hop, "level">[] = [];
  const own = copies?.get(row.participant);
  if (answer) {
    const state = answer.kind === "ack" ? "delivered" : "failed";
    back.push({ participant: row.participant, state, label: ackText(row, answer) });
  }
  if (own) back.push({ participant: row.participant, state: "delivered", label: duration(Math.max(0, own.atMs - row.atMs)) });
  for (const one of deliveries) {
    const { participant } = one;
    if (one.state === "delivered") back.push({ participant, state: "delivered", label: duration(one.ms) });
    else if (one.state === "waiting") back.push({ participant, state: "waiting", label: "…" });
    else if (one.state === "missed") back.push({ participant, state: "failed", label: "lost" });
  }
  const used = [0, 0];
  return back
    .toSorted((a, b) => a.participant - b.participant)
    .map((hop) => {
      const side = laneOf(hop.participant) < serverLane ? 0 : 1;
      const level = used[side] ?? 0;
      used[side] = level + 1;
      return { ...hop, level };
    });
}

/** Rows that say something happened, with nothing to draw an arrow for. */
export const isPlain = (rows: StreamRow[]): boolean =>
  rows.every((row) => row.kind === "comment" || row.item?.type === "typing");

export function heightOf(item: FlowItem, hops: Hop[]): number {
  if (item.kind !== "run") return noteHeight;
  if (isPlain(item.rows)) return plainHeight;
  if (hops.length === 0) return arrowHeight;
  return exchangeHeight + hopHeight * Math.max(...hops.map((hop) => hop.level));
}

/** Where each item starts, with the total height last. */
export function layoutOf(heights: number[]): number[] {
  const offsets = [0];
  for (const height of heights) offsets.push((offsets.at(-1) ?? 0) + height);
  return offsets;
}

/** The item at this scroll position, found by halving. */
export function indexAt(offsets: number[], top: number): number {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((offsets[middle] ?? 0) <= top) low = middle;
    else high = middle - 1;
  }
  return Math.min(low, Math.max(0, offsets.length - 2));
}
