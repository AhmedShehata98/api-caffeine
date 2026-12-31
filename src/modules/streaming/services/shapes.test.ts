import { describe, expect, it } from "vitest";

import { shapePath, shapePolygon } from "./shapes";

describe("shapes", () => {
  it("stays inside its box", () => {
    for (const name of ["cookie", "clover", "flower", "tri", "sun"] as const) {
      const numbers = [...shapePolygon(name).matchAll(/([\d.-]+)%/g)].map((m) => Number(m[1]));
      expect(numbers).toHaveLength(144);
      expect(Math.min(...numbers)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...numbers)).toBeLessThanOrEqual(100);
    }
  });

  it("centres a path where it is asked to", () => {
    expect(shapePath("round", 10, 20, 5)).toMatch(/^M15\.0 20\.0L/);
  });
});
