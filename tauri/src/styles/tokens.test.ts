import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { buildCss, fixturePath, outPath } from "../../scripts/tokens.mjs";

const tokens = JSON.parse(readFileSync(fixturePath, "utf8"));

describe("theme tokens", () => {
  it("tokens.css is in step with the Dart fixture (run `npm run tokens`)", () => {
    // Git on Windows may check the file out with CRLF line endings.
    expect(readFileSync(outPath, "utf8").replaceAll("\r\n", "\n")).toBe(buildCss(tokens));
  });

  it("keeps the brand values from the project rules", () => {
    expect(tokens.seed).toBe("#ff6a00");
    expect(tokens.dark.scheme.primary).toBe("#ff6a00");
    expect(tokens.light.scheme.primary).toBe("#b84d00");
  });

  it("carries every method and status colour in both themes", () => {
    const css = readFileSync(outPath, "utf8");
    for (const theme of ["dark", "light"] as const) {
      for (const [name, hex] of Object.entries<string>(tokens[theme].http)) {
        expect(css).toContain(`--h-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${hex};`);
      }
    }
  });
});
