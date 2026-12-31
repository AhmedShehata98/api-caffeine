import { describe, expect, it } from "vitest";

import { formatJson, jsonProblem, stringAt } from "./jsonText";

describe("jsonProblem", () => {
  it.each(["", "  ", "{}", "[1, -2.5e3, true, null]", '{"a":{{id}},"b":"{{x}}",{{key}}:[]}', "{{body}}", '"é\\n"'])(
    "accepts %j",
    (text) => expect(jsonProblem(text)).toBeNull(),
  );

  it.each([
    ['{"a":1,}', "Remove the comma before this"],
    ['{"a" 1}', "Expected “:”"],
    ["{a:1}", "Unexpected “a”"],
    ['{"a":1', "Missing “}”"],
    ['["x', "This string is not closed or has a bad escape"],
    ["[1 2]", "Expected “,” or “]”"],
    ["{} {}", "Expected the end"],
    ["01", "Unexpected “01”"],
    ["{'a':1}", "Unexpected “'a'”"],
    ["[}", "Expected a value"],
  ])("explains %j", (text, message) => expect(jsonProblem(text)?.message).toBe(message));

  it("points at the piece that is wrong", () => {
    expect(jsonProblem('{"a":oops}')).toMatchObject({ from: 5, to: 9 });
  });

  it("takes very deep nesting", () => {
    expect(jsonProblem("[".repeat(100_000) + "]".repeat(100_000))).toBeNull();
  });
});

describe("formatJson", () => {
  it("indents and keeps every value as written", () => {
    expect(formatJson('{"id":12345678901234567890,"v":{{v}},"e":{},"l":[1.50,"a b"]}')).toBe(
      '{\n  "id": 12345678901234567890,\n  "v": {{v}},\n  "e": {},\n  "l": [\n    1.50,\n    "a b"\n  ]\n}',
    );
  });

  it("leaves wrong or empty text alone", () => {
    expect(formatJson("{")).toBeNull();
    expect(formatJson(" ")).toBeNull();
  });
});

describe("stringAt", () => {
  const at = (marked: string) => stringAt(marked.replace("|", ""), marked.indexOf("|"));

  it("offers the other names inside a name, also after a variable", () => {
    expect(at('{"name":1,"id":{{id}},"na|"}')).toEqual({ from: 23, names: ["name", "id"] });
  });

  it("offers no names inside a value", () => {
    expect(at('{"a":"x|"}')?.names).toBeNull();
    expect(at('["x|"]')?.names).toBeNull();
  });

  it("knows when the cursor is in no string", () => {
    expect(at('{"a":1|}')).toBeNull();
  });
});
