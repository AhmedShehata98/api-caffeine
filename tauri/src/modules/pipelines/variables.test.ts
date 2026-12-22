import { describe, expect, it } from "vitest";

import type { StepSummary } from "./models";
import { earlierSteps, insertVariable, responseExpression } from "./variables";

const step = (id: string, enabled = true): StepSummary => ({ id, name: id, requestId: "r", enabled, timeoutMs: null });

describe("Pipeline variables", () => {
  it("offers only enabled earlier steps with an ID of their own", () => {
    const steps = [step("a"), step("off", false), step("twin"), step("twin"), step("b"), step("c")];
    expect(earlierSteps(steps, "b").map((s) => s.id)).toEqual(["a"]);
    expect(earlierSteps(steps, "missing")).toEqual([]);
  });

  it("puts a variable into JSON as a string, or inside the string already there", () => {
    const expression = responseExpression("s", "body", '["id"]');
    const bare = insertVariable('{"a":}', { start: 5, end: 5 }, expression, true);
    expect(JSON.parse(bare.text)).toEqual({ a: expression });
    const inside = insertVariable('{"a":"x "}', { start: 8, end: 8 }, expression, true);
    expect(JSON.parse(inside.text)).toEqual({ a: `x ${expression}` });
    expect(insertVariable("a={{", { start: 2, end: 4 }, "{{v}}", false)).toEqual({ text: "a={{v}}", cursor: 7 });
  });
});
