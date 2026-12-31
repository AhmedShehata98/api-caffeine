import { describe, expect, it } from "vitest";

import type { StreamPreviewItem, StreamRow } from "../../../lib/ipc/stream";
import { foldAnswer } from "./answer";
import { toSeries } from "./values";

const row = (sequence: number, atMs: number, item: StreamPreviewItem | null): StreamRow => ({
  sequence,
  atMs,
  direction: "received",
  format: "text", participant: 0,
  kind: "message",
  event: null,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "",
  item,
});

const piece = (text: string, more: Partial<Extract<StreamPreviewItem, { type: "answer" }>> = {}): StreamPreviewItem => ({
  type: "answer",
  text,
  reasoning: "",
  usage: null,
  end: false,
  ...more,
});

const point = (name: string, value: number) => ({ name, value });

describe("foldAnswer", () => {
  it("joins text, marks pauses and keeps the newest usage", () => {
    const answer = foldAnswer([
      row(1, 100, piece("", { reasoning: "Think.", usage: { input: 5, output: 1 } })),
      row(2, 200, piece("Hi ")),
      row(3, 300, null),
      row(4, 1_700, piece("there")),
      row(5, 1_750, piece("", { usage: { input: null, output: 7 }, end: true })),
    ]);
    expect(answer.parts).toEqual([
      { sequence: 2, text: "Hi " },
      { sequence: 4, pauseMs: 1_500 },
      { sequence: 4, text: "there" },
    ]);
    expect(answer.reasoning).toBe("Think.");
    expect(answer.usage).toEqual({ input: 5, output: 7 });
    expect([answer.ended, answer.firstTextMs, answer.lastMs, answer.chunks]).toEqual([true, 200, 1_750, 2]);
  });
});

describe("toSeries", () => {
  it("makes one series for each name", () => {
    const series = toSeries([
      row(1, 0, { type: "values", points: [point("cpu", 1), point("memory", 2)] }),
      row(2, 1, { type: "values", points: [point("cpu", 3)] }),
    ]);
    expect(series.map((s) => [s.name, s.points.map((p) => p.value)])).toEqual([
      ["cpu", [1, 3]],
      ["memory", [2]],
    ]);
  });
});
