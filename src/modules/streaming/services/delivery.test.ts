import { describe, expect, it } from "vitest";

import type { StreamRow, StreamRowKind } from "../../../lib/ipc/stream";
import { deliveriesOf } from "./delivery";

let sequence = 0;

const row = (
  participant: number,
  atMs: number,
  kind: StreamRowKind,
  direction: "sent" | "received" = "received",
  id: string | null = null,
): StreamRow => ({
  sequence: ++sequence,
  atMs,
  direction,
  kind,
  format: "text",
  participant,
  event: null,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "",
  item: kind === "message" ? { type: "chat", text: "Hi", id, sender: null } : null,
});

const of = (rows: StreamRow[], elapsed = 100, over = false) =>
  [...deliveriesOf(rows, { count: 3, elapsed, over, live: [true, true, true] }).values()];

describe("deliveriesOf", () => {
  const open = () => [row(0, 0, "open"), row(1, 0, "open"), row(2, 0, "open"), row(2, 5, "close")];

  it("says who got a message, after how long, and who was offline", () => {
    const rows = [...open(), row(0, 10, "message", "sent", "a"), row(1, 52, "message", "received", "a")];
    expect(of(rows)).toEqual([
      [
        { participant: 1, state: "delivered", ms: 42 },
        { participant: 2, state: "offline" },
      ],
    ]);
  });

  it("waits for 5 s, then says it was not received", () => {
    const rows = [...open(), row(0, 10, "message", "sent", "a"), row(0, 20, "message", "received", "a")];
    expect(of(rows, 5009)[0]?.[0]).toEqual({ participant: 1, state: "waiting" });
    expect(of(rows, 5010)[0]?.[0]).toEqual({ participant: 1, state: "missed" });
    expect(of(rows, 100, true)[0]?.[0]).toEqual({ participant: 1, state: "missed" });
  });

  it("cannot tell when the server drops the ID", () => {
    const rows = [...open(), row(0, 10, "message", "sent", "a"), row(1, 20, "message", "received", "m7")];
    expect(of(rows, 6000)[0]?.[0]).toEqual({ participant: 1, state: "unknown" });
  });

  it("finds a copy that was logged before the message", () => {
    const rows = [...open(), row(1, 9, "message", "received", "a"), row(0, 10, "message", "sent", "a")];
    expect(of(rows)[0]?.[0]).toEqual({ participant: 1, state: "delivered", ms: 0 });
  });
});
