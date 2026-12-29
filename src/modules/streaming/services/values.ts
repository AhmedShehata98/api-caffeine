import type { StreamRow } from "../../../lib/ipc/stream";

/** Points drawn for one series. */
const pointLimit = 300;

export interface Series {
  name: string;
  points: { sequence: number; value: number }[];
}

export function toSeries(rows: StreamRow[]): Series[] {
  const series = new Map<string, Series>();
  for (const row of rows) {
    if (row.item?.type !== "values") continue;
    for (const { name, value } of row.item.points) {
      const one = series.get(name) ?? { name, points: [] };
      one.points.push({ sequence: row.sequence, value });
      series.set(name, one);
    }
  }
  return [...series.values()].map((s) => ({ ...s, points: s.points.slice(-pointLimit) }));
}
