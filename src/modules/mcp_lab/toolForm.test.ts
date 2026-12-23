import { describe, expect, it } from "vitest";

import { argumentsText, cut, isVariantValue, jsonValue } from "./toolForm";

describe("tool form values", () => {
  it("recognises only the exact variant wrapper", () => {
    expect(isVariantValue({ $variant: 1, value: "x" })).toBe(true);
    expect(isVariantValue({ $variant: 1, value: "x", extra: 1 })).toBe(false);
    expect(isVariantValue({ $variant: "1", value: "x" })).toBe(false);
    expect(isVariantValue([1, 2])).toBe(false);
    expect(isVariantValue(null)).toBe(false);
  });

  it("strips wrappers at any depth, in objects and lists", () => {
    const value = { a: { $variant: 0, value: [{ $variant: 2, value: 5 }, "x"] }, b: null };
    expect(jsonValue(value)).toEqual({ a: [5, "x"], b: null });
    expect(argumentsText(value)).toBe('{"a":[5,"x"],"b":null}');
  });

  it("cuts text without splitting a surrogate pair", () => {
    expect(cut("abc", 5)).toBe("abc");
    expect(cut("abcdef", 3)).toBe("abc");
    expect(cut("ab😀cd", 3)).toBe("ab");
    expect(cut("ab😀cd", 4)).toBe("ab😀");
  });
});
