import { describe, expect, it } from "vitest";

import type { StreamRow, StreamRowKind } from "../../../lib/ipc/stream";
import { moveMoment, rowsAt, toWave } from "./timeline";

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
});
