import { render, screen } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase/client", async (original) => ({
  ...(await original<typeof import("../lib/supabase/client")>()),
  readSupabaseConfig: () => null,
}));

import { App } from "./App";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "bindings" ? [] : sources(path);
    return /\.(tsx?|css)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("shell rules", () => {
  it("tells the user when the build has no Supabase values", () => {
    render(<App />);
    expect(screen.getByText(/Missing VITE_SUPABASE_URL \/ VITE_SUPABASE_ANON_KEY/)).toBeInTheDocument();
  });

  it("never shows Mac key symbols or Cmd in keyboard hints", () => {
    for (const file of sources(join(__dirname, ".."))) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/⌘|⌥|\bCmd\+|\bCommand\+/);
    }
  });

  it("takes animation time away under reduced motion", () => {
    const css = readFileSync(join(__dirname, "../styles/app.css"), "utf8");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation-duration: 0\.001ms !important[\s\S]*transition-duration: 0\.001ms !important/);
  });

  it("loads fonts only from bundled files", () => {
    const css = readFileSync(join(__dirname, "../styles/fonts.css"), "utf8");
    const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
    expect(urls.length).toBe(4);
    for (const url of urls) expect(url).toMatch(/^"\.\.\/assets\/fonts\//);
  });
});
