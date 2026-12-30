import type { StreamRow } from "../../../lib/ipc/stream";

/** The line shows this much, ending at the newest point. */
export const valuesWindowMs = 30_000;
/** How far back the change beside a value looks. */
export const changeMs = 10_000;
/** Points drawn for one series. */
const pointLimit = 300;

export interface Point {
  sequence: number;
  atMs: number;
  value: number;
}

export interface Series {
  name: string;
  points: Point[];
  /** The newest value less the one ten seconds before it; `null` while it has not run that long. */
  change: number | null;
}

function changeOf(points: Point[]): number | null {
  const latest = points.at(-1);
  const before = latest && points.findLast((point) => point.atMs <= latest.atMs - changeMs);
  return before ? latest.value - before.value : null;
}

/** The points of the window, thinned evenly when there are too many; the newest always stays. */
function windowOf(points: Point[]): Point[] {
  const from = (points.at(-1)?.atMs ?? 0) - valuesWindowMs;
  const inside = points.filter((point) => point.atMs >= from);
  const every = Math.ceil(inside.length / pointLimit);
  return every <= 1 ? inside : inside.filter((_, i) => (inside.length - 1 - i) % every === 0);
}

export function toSeries(rows: StreamRow[]): Series[] {
  const series = new Map<string, Point[]>();
  for (const row of rows) {
    if (row.item?.type !== "values") continue;
    for (const { name, value } of row.item.points) {
      const points = series.get(name) ?? [];
      points.push({ sequence: row.sequence, atMs: row.atMs, value });
      series.set(name, points);
    }
  }
  return [...series].map(([name, points]) => ({ name, points: windowOf(points), change: changeOf(points) }));
}
