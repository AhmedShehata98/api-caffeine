import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

import { useToasts } from "../../../components/toast/toast";
import { ToastHost } from "../../../components/toast/ToastHost";
import { TooltipProvider } from "../../../components/Tooltip";
import { parseNotes } from "../services/notes";
import { ReleaseNotesDialog } from "../updates";

const markdown = `### Changes

- The app **updates itself**, and
  says so with \`latest.json\`.
- See [the guide](https://example.com/guide).

### Fixes

<img src=x onerror=alert(1)>
`;

/** Stands in for the Rust store. */
let kept: { version: string; notes: string } | null;

async function start() {
  const view = render(
    <TooltipProvider>
      <ReleaseNotesDialog />
      <ToastHost />
    </TooltipProvider>,
  );
  await waitFor(() => expect(core.invoke).toHaveBeenCalledWith("pending_release_notes"));
  return view;
}

beforeEach(() => {
  kept = { version: "3.0.2", notes: markdown };
  useToasts.setState({ toasts: [] });
  core.invoke.mockReset().mockImplementation(async (cmd: string) => {
    if (cmd === "pending_release_notes") return kept;
    if (cmd === "clear_release_notes") kept = null;
    return null;
  });
});

describe("release notes dialog", () => {
  it("shows the notes of the new version, with its links opening in the browser", async () => {
    await start();
    const dialog = within(await screen.findByRole("dialog", { name: "What's new in v3.0.2" }));
    expect(dialog.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Changes", "Fixes"]);
    expect(dialog.getAllByRole("listitem")[0]).toHaveTextContent("The app updates itself, and says so with latest.json.");
    expect(dialog.getByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "the guide" }));
    expect(core.invoke).toHaveBeenCalledWith("open_external", { url: "https://example.com/guide" });
    await userEvent.click(dialog.getByRole("button", { name: "View on GitHub" }));
    expect(core.invoke).toHaveBeenCalledWith("open_external", {
      url: "https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.0.2",
    });
  });

  it.each([
    ["Got it", () => userEvent.click(screen.getByRole("button", { name: "Got it" }))],
    ["Esc", () => userEvent.keyboard("{Escape}")],
  ])("shows once: after %s it does not come back", async (_, close) => {
    const first = await start();
    await screen.findByRole("dialog");
    await close();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(kept).toBeNull();
    first.unmount();
    await start();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows nothing on a normal start", async () => {
    kept = null;
    await start();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("change log text", () => {
  it("reads every section of our own change log without leftover marks", () => {
    const sections = readFileSync("CHANGELOG.md", "utf8").split(/^## .*$/m).slice(1);
    expect(sections.length).toBeGreaterThan(2);
    for (const section of sections) {
      const blocks = parseNotes(section);
      expect(blocks.some((b) => b.kind === "list")).toBe(true);
      const text = blocks
        .flatMap((b) => (b.kind === "list" ? b.items.flat() : b.content))
        .filter((part) => part.kind === "text")
        .map((part) => part.text);
      for (const part of text) expect(part).not.toMatch(/\*\*|`|\]\(|^#/);
    }
  });
});
