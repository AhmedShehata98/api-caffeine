import { describe, expect, it } from "vitest";

import type { StreamRow, StreamRowKind } from "../../../lib/ipc/stream";
import { runSummary, toFlow } from "./flow";

const row = (sequence: number, atMs: number, event: string | null = null, kind: StreamRowKind = "message"): StreamRow => ({
  sequence,
  atMs,
  direction: "received",
  format: "text", participant: 0,
  kind,
  event,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "x",
  item: null,
});

const shape = (rows: StreamRow[]) =>
  toFlow(rows).map((item) =>
    item.kind === "run" ? `${item.type} x${item.rows.length}` : item.kind === "quiet" ? `quiet ${item.ms}` : item.row.kind,
  );

describe("toFlow", () => {
  it("joins chunks of one type and splits on another type or a pause", () => {
    const chunks = Array.from({ length: 118 }, (_, i) => row(i + 1, i * 50));
    expect(shape(chunks)).toEqual(["message x118"]);
    expect(runSummary("message", chunks)).toBe("118 chunks · 20/s");
    expect(shape([row(1, 0), row(2, 10, "done"), row(3, 20), row(4, 1_500)])).toEqual([
      "message x1",
      "done x1",
      "message x1",
      "message x1",
    ]);
  });

  it("labels long silences, but not the wait before a reconnect", () => {
    expect(shape([row(1, 0), row(2, 5_000)])).toEqual(["message x1", "quiet 5000", "message x1"]);
    expect(
      shape([row(1, 0), row(2, 10, null, "drop"), row(3, 10, null, "wait"), row(4, 9_000, null, "resume")]),
    ).toEqual(["message x1", "drop", "wait", "resume"]);
  });
});
