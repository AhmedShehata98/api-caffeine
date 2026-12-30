import { describe, expect, it } from "vitest";

import { closeMeaning } from "../constants/closeCodes";
import { toPayload } from "./payload";

describe("toPayload", () => {
  it("sends hex as bytes, whatever the spacing", () => {
    expect(toPayload("hex", "00 FF\n07")).toEqual({ ok: true, value: { type: "base64", data: "AP8H" } });
    expect(toPayload("hex", "0g").ok).toBe(false);
  });

  it("keeps JSON as it was typed", () => {
    expect(toPayload("json", '{ "a":1 }')).toEqual({ ok: true, value: { type: "text", text: '{ "a":1 }' } });
    expect(toPayload("json", "{").ok).toBe(false);
  });
});

describe("closeMeaning", () => {
  it("explains every code", () => {
    expect(closeMeaning(1006)).toBe("lost without a goodbye");
    expect(closeMeaning(3001)).toContain("library");
    expect(closeMeaning(4999)).toContain("application");
    expect(closeMeaning(2000)).toBe("unknown code");
  });
});
