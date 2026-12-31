import { describe, expect, it } from "vitest";

import type { StreamRow } from "../../../lib/ipc/stream";
import { exchangesOf } from "./delivery";
import { toFlow } from "./flow";
import { heightOf, hopsOf, indexAt, layoutOf } from "./flowLayout";

const row = (sequence: number, extra: Partial<StreamRow> = {}): StreamRow => ({
  sequence,
  atMs: sequence * 10,
  direction: "received",
  kind: "message",
  format: "text",
  participant: 0,
  event: null,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "x",
  item: null,
  ...extra,
});

const chat = (id: string) => ({ type: "chat" as const, text: "hi", id, sender: null });

describe("flow layout", () => {
  it("puts a message and its copies on one row, taller for each further receiver", () => {
    const rows = [
      row(1, { direction: "sent", item: chat("a") }),
      row(2, { item: chat("a") }),
      row(3, { participant: 1, item: chat("a") }),
      row(4, { participant: 2, item: chat("a") }),
    ];
    const [exchange] = exchangesOf(rows).sent;
    const paired = new Set([...(exchange?.copies.values() ?? [])].map((copy) => copy.sequence));
    const items = toFlow(rows, paired, new Set([1]));
    expect(items).toHaveLength(1);
    const hops = hopsOf(rows[0]!, exchange?.copies, [
      { participant: 1, state: "delivered", ms: 20 },
      { participant: 2, state: "missed" },
    ]);
    expect(hops.map((hop) => [hop.participant, hop.level, hop.label])).toEqual([
      [0, 0, "10 ms"],
      [1, 0, "20 ms"],
      [2, 1, "lost"],
    ]);
    expect(heightOf(items[0]!, hops)).toBe(78);
  });

  it("gives comments less room than an arrow, and finds the row at a position", () => {
    const items = toFlow([row(1, { kind: "comment" }), row(2), row(3), row(4, { kind: "drop" })]);
    const offsets = layoutOf(items.map((item) => heightOf(item, [])));
    expect(offsets).toEqual([0, 26, 70, 98]);
    expect([0, 25, 26, 69, 70, 500].map((top) => indexAt(offsets, top))).toEqual([0, 0, 1, 1, 2, 2]);
  });
});
