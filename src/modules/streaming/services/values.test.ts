import { describe, expect, it } from "vitest";

import type { StreamRow } from "../../../lib/ipc/stream";
import { toSeries } from "./values";

const row = (sequence: number, atMs: number, value: number): StreamRow => ({
  sequence,
  atMs,
  direction: "received",
  kind: "message",
  format: "text",
  participant: 0,
  event: null,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "",
  item: { type: "values", points: [{ name: "price", value }] },
});

describe("toSeries", () => {
  it("keeps the last thirty seconds and says how the value changed in ten", () => {
    const [series] = toSeries([row(1, 0, 1), row(2, 20_000, 5), row(3, 35_000, 8), row(4, 45_000, 6)]);
    expect(series?.points.map((p) => p.value)).toEqual([5, 8, 6]);
    expect(series?.change).toBe(-2);
  });

  it("has no change before it ran for ten seconds", () => {
    expect(toSeries([row(1, 0, 1), row(2, 9_000, 5)])[0]?.change).toBeNull();
  });

  it("thins a fast stream and keeps the newest point", () => {
    const rows = Array.from({ length: 1_000 }, (_, i) => row(i, i * 10, i));
    const points = toSeries(rows)[0]?.points ?? [];
    expect(points.length).toBeLessThanOrEqual(300);
    expect(points.at(-1)?.value).toBe(999);
  });
});
