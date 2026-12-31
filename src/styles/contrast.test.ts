import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { tintFor } from "../components/PersonAvatar";
import { people } from "../modules/streaming/components/Avatar";

/*
 * WCAG 2.2 AA contrast of the colour pairs the components really use, in both themes:
 * 4.5:1 for text, 3:1 for the edges and marks that identify a control.
 */
type Rgb = [number, number, number];

const css = (name: string) => readFileSync(`src/styles/${name}.css`, "utf8").replaceAll("\r\n", "\n");
const files = `${css("tokens")}\n${css("app")}\n${css("streaming")}`;

function variables(theme: "dark" | "light"): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, selector = "", body = ""] of files.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (/data-theme/.test(selector) && !selector.includes(`data-theme="${theme}"`)) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) found.set(name, value.trim());
  }
  return found;
}

const hex = (value: string): Rgb => {
  const [, r = "", g = "", b = ""] = /^#(..)(..)(..)$/.exec(value) ?? [];
  if (r === "") throw new Error(`Not a hex colour: ${value}`);
  return [parseInt(r, 16), parseInt(g, 16), parseInt(b, 16)];
};

/** `share` percent of `a` over `b`, as `color-mix(in srgb, …)` does. */
const mix = (a: Rgb, share: number, b: Rgb): Rgb => {
  const at = (i: 0 | 1 | 2) => (a[i] * share + b[i] * (100 - share)) / 100;
  return [at(0), at(1), at(2)];
};

const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

describe.each(["dark", "light"] as const)("%s theme contrast", (theme) => {
  const vars = variables(theme);
  const c = (name: string): Rgb => {
    const value = vars.get(`--c-${name}`);
    if (value === undefined) throw new Error(`No token --c-${name}`);
    return hex(value);
  };
  const surfaces = ["surface", "surface-container", "surface-container-high"].map((name) => [name, c(name)] as const);
  /** Hover is 8% of the content colour, focus and pressed 10%. */
  const pressed = (content: Rgb, container: Rgb) => mix(content, 10, container);

  it.each(surfaces)("text on %s", (_, background) => {
    for (const text of ["on-surface", "on-surface-variant", "primary", "error"]) {
      expect(contrast(c(text), background), text).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(surfaces)("a text button on its own state layer over %s", (_, background) => {
    const strong = mix(c("primary"), 70, c("on-surface"));
    expect(contrast(strong, pressed(strong, background))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(surfaces)("a danger menu item on its state layer over %s", (_, background) => {
    expect(contrast(c("error"), pressed(c("error"), background))).toBeGreaterThanOrEqual(4.5);
  });

  it("filled and danger buttons, at rest and pressed", () => {
    for (const role of ["primary", "error"]) {
      expect(contrast(c(`on-${role}`), c(role)), role).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c(`on-${role}`), pressed(c("scrim"), c(role))), `${role} pressed`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the selected row, at rest and pressed", () => {
    const text = c("on-primary-container");
    expect(contrast(text, c("primary-container"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(text, pressed(text, c("primary-container")))).toBeGreaterThanOrEqual(4.5);
  });

  it("snackbar text", () => {
    expect(contrast(c("on-surface"), c("surface-container-highest"))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(surfaces)("connection state marks and notices on %s", (_, background) => {
    const status = (name: string) => hex(vars.get(`--h-${name}`) ?? "");
    for (const mark of ["status2xx", "status3xx", "status4xx", "status5xx"]) {
      expect(contrast(status(mark), background), mark).toBeGreaterThanOrEqual(3);
    }
    // Small warning text, such as a long silence.
    expect(contrast(status("status4xx"), background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(surfaces)("field borders and the focus line on %s", (_, background) => {
    for (const line of ["input-border", "primary", "error"]) {
      expect(contrast(c(line), background), line).toBeGreaterThanOrEqual(3);
    }
  });

  it("method and status pills on their tint", () => {
    const pills = [...vars.keys()].filter((name) => name.startsWith("--h-"));
    expect(pills.length).toBeGreaterThan(8);
    for (const name of pills) {
      const color = hex(vars.get(name) ?? "");
      expect(contrast(color, mix(color, 15, c("surface"))), name).toBeGreaterThanOrEqual(4.5);
    }
  });

  /** A Streaming surface: a token, or a mix of two, as `streaming.css` writes it. */
  const stream = (name: string): Rgb => {
    const value = vars.get(`--stream-${name}`) ?? "";
    const mixed = /^color-mix\(in srgb, var\(--c-([\w-]+)\) (\d+)%, var\(--c-([\w-]+)\)\)$/.exec(value);
    if (mixed) return mix(c(mixed[1] ?? ""), Number(mixed[2]), c(mixed[3] ?? ""));
    return c(/^var\(--c-([\w-]+)\)$/.exec(value)?.[1] ?? "");
  };
  const streamSurfaces = ["page", "pane", "well", "raise", "top"].map((name) => [name, stream(name)] as const);

  it.each(streamSurfaces)("Streaming text and control edges on the %s surface", (_, background) => {
    for (const text of ["on-surface", "on-surface-variant"]) {
      expect(contrast(c(text), background), text).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(c("input-border"), background)).toBeGreaterThanOrEqual(3);
  });

  it("LLM chat bubbles, notes and marks", () => {
    for (const role of ["secondary-container", "error-container"]) {
      expect(contrast(c(`on-${role}`), c(role)), role).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(hex(vars.get("--h-status4xx") ?? ""), stream("raise"))).toBeGreaterThanOrEqual(3);
  });

  it.each(["pane", "well", "raise"])("Streaming accent text on the %s surface", (name) => {
    for (const text of ["primary", "error"]) {
      expect(contrast(c(text), stream(name)), text).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the selected segment", () => {
    const text = c("on-secondary-container");
    const container = c("secondary-container");
    expect(contrast(text, pressed(text, container))).toBeGreaterThanOrEqual(4.5);
  });

  it("initials and own messages on every participant's tint", () => {
    for (const { colour } of people) {
      const person = hex(vars.get(colour.slice(4, -1)) ?? "");
      expect(contrast(c("on-surface"), mix(person, 42, stream("pane"))), colour).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c("on-surface"), mix(person, 30, stream("well"))), colour).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("initials on every avatar tint", () => {
    const tints = new Set("abcdef".split("").map(tintFor));
    expect(tints.size).toBe(6);
    for (const value of tints) {
      const tint = hex(value);
      expect(contrast(mix(tint, 45, c("on-surface")), mix(tint, 22, c("surface"))), value).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("code colours", () => {
    const names = [...vars.keys()].filter((name) => name.startsWith("--code-") && vars.get(name)?.startsWith("#"));
    expect(names.length).toBeGreaterThan(3);
    for (const name of names) {
      expect(contrast(hex(vars.get(name) ?? ""), c("surface")), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
