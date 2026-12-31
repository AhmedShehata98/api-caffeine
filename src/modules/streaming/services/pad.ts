import type { StreamRow } from "../../../lib/ipc/stream";
import { isRow } from "../../../lib/supabase/rows";

/** A point of a drawing on the shared pad: stroke, number and place from 0 to 1. */
export interface PadPoint {
  stroke: number;
  n: number;
  x: number;
  y: number;
}

export const padMessage = ({ stroke, n, x, y }: PadPoint): string =>
  JSON.stringify({ pad: stroke, n, x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });

export function readPadPoint(text: string): PadPoint | null {
  if (!text.startsWith('{"pad":')) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (!isRow(value)) return null;
    const { pad, n, x, y } = value;
    return typeof pad === "number" && typeof n === "number" && typeof x === "number" && typeof y === "number"
      ? { stroke: pad, n, x, y }
      : null;
  } catch {
    return null;
  }
}

export const receivedPoints = (rows: StreamRow[]): PadPoint[] =>
  rows.flatMap((row) => (row.kind === "message" && row.direction === "received" ? (readPadPoint(row.extract) ?? []) : []));

/**
 * The points this side sent that did not come back. Only an echo shows this, so
 * one is missing once a later one has arrived.
 */
export function lostPoints(sent: PadPoint[], received: PadPoint[]): PadPoint[] {
  const arrived = new Set(received.map((point) => point.n));
  const last = received.reduce((max, point) => Math.max(max, point.n), 0);
  return sent.filter((point) => point.n < last && !arrived.has(point.n));
}

/** A figure for those without a pointer. */
export const drawing = (points: number): { x: number; y: number }[] =>
  Array.from({ length: points }, (_, i) => {
    const t = (i / (points - 1)) * Math.PI * 2;
    return { x: 0.5 + 0.38 * Math.sin(3 * t), y: 0.5 + 0.38 * Math.sin(2 * t) };
  });
