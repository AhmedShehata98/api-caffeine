import { describe, expect, it } from "vitest";

import type { StreamRow } from "../../../lib/ipc/stream";
import {
  checkFromMessage,
  checksFromJson,
  checksToJson,
  closeOutcome,
  coreChecks,
  deliveryOutcome,
} from "./checks";
import type { Delivery } from "./delivery";

const delivered = (...list: Delivery[]) => new Map([[1, list]]);

describe("checks", () => {
  it("keeps a kind it does not know, and sends the core only its own", () => {
    const stored = [
      { id: "a", type: "json" },
      { id: "b", type: "delivery", withinMs: 500 },
      { id: "c", type: "later", extra: 1 },
      { id: "d", type: "silence" },
    ];
    const checks = checksFromJson(stored);
    expect(checksToJson(checks)).toEqual(stored);
    expect(checks.map((c) => c.rule?.type ?? null)).toEqual(["json", "delivery", null, null]);
    expect(coreChecks(checks)).toEqual([{ id: "a", rule: { type: "json" } }]);
  });

  it("works out delivery between participants", () => {
    const ok: Delivery = { participant: 1, state: "delivered", ms: 40 };
    expect(deliveryOutcome(100, delivered(ok), 1).note).toBe("Needs two participants");
    expect(deliveryOutcome(100, new Map(), 2).state).toBe("waiting");
    expect(deliveryOutcome(100, delivered(ok, { participant: 2, state: "offline" }), 3)).toEqual({ state: "passed", note: "Slowest 40 ms" });
    expect(deliveryOutcome(30, delivered(ok), 2).state).toBe("failed");
    expect(deliveryOutcome(100, delivered(ok, { participant: 2, state: "missed" }), 3).note).toBe("1 not delivered");
    expect(deliveryOutcome(100, delivered({ participant: 1, state: "unknown" }), 2).state).toBe("waiting");
  });

  it("works out the close code once every socket closed", () => {
    const closed = { state: "closed", by: "user", code: 1000, reason: "" } as const;
    expect(closeOutcome(1000, []).state).toBe("waiting");
    expect(closeOutcome(1000, [closed, { state: "connecting" }]).state).toBe("waiting");
    expect(closeOutcome(1000, [closed]).state).toBe("passed");
    expect(closeOutcome(4001, [closed]).note).toBe("Closed with 1000");
  });

  it("makes a check from a message", () => {
    const row = { atMs: 1200 } as StreamRow;
    expect(checkFromMessage(row, '{"id":7,"type":"ready"}')).toEqual({ type: "match", path: "$.type", equals: "ready", withinMs: 3000 });
    expect(checkFromMessage(row, "[DONE]")).toEqual({ type: "match", path: "", equals: "[DONE]", withinMs: 3000 });
  });
});
