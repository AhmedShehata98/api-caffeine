import { describe, expect, it } from "vitest";

import type { StreamRow, StreamRowKind } from "../../../lib/ipc/stream";
import { moveMoment, ripplePath, rowsAt, toWave } from "./timeline";

const row = (sequence: number, atMs: number, kind: StreamRowKind = "message"): StreamRow => ({
  sequence,
  atMs,
  direction: "received",
  format: "text", participant: 0,
  kind,
  event: null,
  eventId: null,
  retryMs: null,
  size: 10,
  extract: "",
  item: null,
});

describe("timeline", () => {
  it("steps back and returns to live at the end", () => {
    expect(moveMoment(null, -1_000, 10_000)).toBe(9_000);
    expect(moveMoment(9_000, 1_000, 10_000)).toBeNull();
    expect(moveMoment(500, -5_000, 10_000)).toBe(0);
    expect(rowsAt([row(1, 100), row(2, 9_500)], 9_000).map((r) => r.sequence)).toEqual([1]);
  });

  it("shows the last thirty seconds, with silences and the part before the start", () => {
    const wave = toWave([row(1, 1_000), row(2, 1_010), row(3, 9_000), row(4, 9_100, "drop")], 10_000);
    expect(wave.before).toBeCloseTo(2 / 3);
    expect(wave.marks.map((m) => m.kind)).toEqual(["received", "received", "drop"]);
    expect(wave.silences.map((s) => s.ms)).toEqual([7_990]);
  });

  it("draws one ripple for each direction, inside the box, and nothing where it is quiet", () => {
    const marks = [
      { at: 0.5, size: 1, kind: "received" as const },
      { at: 0.5, size: 1, kind: "received" as const },
      { at: 1, size: 1, kind: "sent" as const },
    ];
    const points = [...ripplePath(marks, "received", 600, 48).matchAll(/[ML](\d+) ([\d.]+)/g)];
    expect(points.length).toBeGreaterThan(3);
    for (const [, x, y] of points) {
      expect(Math.abs(Number(x) - 300)).toBeLessThanOrEqual(16);
      expect(Number(y)).toBeGreaterThanOrEqual(5);
      expect(Number(y)).toBeLessThanOrEqual(43);
    }
    expect(ripplePath(marks, "sent", 600, 48)).toMatch(/^M5[89]\d /);
    expect(ripplePath([], "sent", 600, 48)).toBe("");
  });
});
