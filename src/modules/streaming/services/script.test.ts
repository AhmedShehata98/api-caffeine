import { describe, expect, it } from "vitest";

import { maxGapMs, maxSteps, scriptFromJson, withStep, type ScriptStep } from "./script";

const text = { type: "text", text: "hi" } as const;

describe("script", () => {
  it("keeps the gap since the message before, up to ten seconds", () => {
    const first = withStep([], 1000, 1500, 0, text);
    expect(first).toEqual([{ gapMs: 500, participant: 0, payload: text }]);
    expect(withStep(first, 1500, 90_000, 1, text)[1]!.gapMs).toBe(maxGapMs);
    expect(withStep([], null, 5, 0, text)[0]!.gapMs).toBe(0);
  });

  it("stops growing at the limit", () => {
    const full: ScriptStep[] = Array.from({ length: maxSteps }, () => ({ gapMs: 0, participant: 0, payload: text }));
    expect(withStep(full, 0, 1, 0, text)).toBe(full);
  });

  it("reads what was stored and leaves out what it cannot", () => {
    const event = { type: "event", name: "chat", args: ['"a"'], ack: true };
    const stored = [{ gapMs: 99_999, participant: 1, payload: event }, { payload: { type: "nope" } }, 7];
    expect(scriptFromJson(stored)).toEqual([{ gapMs: maxGapMs, participant: 1, payload: event }]);
    expect(scriptFromJson(undefined)).toEqual([]);
  });
});
