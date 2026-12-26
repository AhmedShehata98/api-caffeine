import { describe, expect, it } from "vitest";

import { navigationMotion, sectionOf } from "./navigationMotion";

describe("navigationMotion", () => {
  it.each([
    ["/collections", "/collections/a", "nav-forward"],
    ["/collections", "/request", "nav-forward"],
    ["/collections/a", "/request", "nav-forward"],
    ["/request", "/collections/a", "nav-backward"],
    ["/collections/a", "/collections", "nav-backward"],
    ["/collections", "/settings", "nav-down"],
    ["/pipelines", "/request", "nav-up"],
    ["/settings", "/organization", "nav-up"],
    ["/organization", "/collections", "nav-down"],
  ])("moves from %s to %s as %s", (from, to, motion) => {
    expect(navigationMotion(from, to)).toBe(motion);
  });

  it.each([
    ["/request", "/request"],
    ["/collections/a", "/collections/b"],
    ["/settings", "/settings"],
  ])("has no direction from %s to %s", (from, to) => {
    expect(navigationMotion(from, to)).toBeNull();
  });

  it("counts an open request as part of Collections", () => {
    expect(sectionOf("/request")).toBe(sectionOf("/collections/a"));
    expect(sectionOf("/settings")).not.toBe(sectionOf("/collections"));
  });
});
