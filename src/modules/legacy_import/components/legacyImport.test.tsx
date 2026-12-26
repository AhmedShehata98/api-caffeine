import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ImportReport } from "../../../lib/ipc/legacy";
import { draftsFromLegacy } from "../services/drafts";
import { LegacyImportNotice } from "./LegacyImportNotice";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

const report = (change: Partial<ImportReport> = {}): ImportReport => ({
  outcome: "imported",
  settings: true,
  labPreferences: 2,
  selection: 1,
  environmentSecrets: 2,
  serverSecrets: 0,
  launchApprovals: 1,
  skipped: [],
  guestSession: false,
  drafts: [],
  acknowledged: false,
  ...change,
});

let shown: ImportReport | null;
let calls: { cmd: string; args: unknown }[];

beforeEach(() => {
  shown = report();
  calls = [];
  core.invoke.mockReset();
  core.invoke.mockImplementation(async (cmd: string, args: unknown) => {
    calls.push({ cmd, args });
    if (cmd === "legacy_import_report") return shown;
    if (cmd === "save_request_drafts") return (args as { drafts: unknown[] }).drafts.length;
    return null;
  });
});

describe("LegacyImportNotice", () => {
  it("says what was copied, never a value, and asks for a new sign-in", async () => {
    render(<LegacyImportNotice />);
    expect(await screen.findByText("Imported from the earlier version")).toBeInTheDocument();
    expect(screen.getByText("Request settings")).toBeInTheDocument();
    expect(screen.getByText("2 environments with secret values")).toBeInTheDocument();
    expect(screen.getByText("1 MCP launch approval")).toBeInTheDocument();
    expect(screen.getByText(/Sign in once/)).toBeInTheDocument();
  });

  it("shows nothing when there is nothing to tell", async () => {
    shown = null;
    render(<LegacyImportNotice />);
    await waitFor(() => expect(calls.some((c) => c.cmd === "legacy_import_report")).toBe(true));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("tells a guest to sign up in the earlier version first", async () => {
    shown = report({ guestSession: true, settings: false, labPreferences: 0, selection: 0, environmentSecrets: 0, launchApprovals: 0 });
    render(<LegacyImportNotice />);
    expect(await screen.findByText(/signed in as a guest/)).toBeInTheDocument();
    expect(screen.queryByText(/were copied/)).not.toBeInTheDocument();
  });

  it("lists what could not be copied", async () => {
    shown = report({ skipped: [{ item: "saved secrets", reason: "it could not be decrypted for this user" }] });
    render(<LegacyImportNotice />);
    expect(await screen.findByText("saved secrets: it could not be decrypted for this user")).toBeInTheDocument();
  });

  it("keeps unsaved requests on this device, then acknowledges once", async () => {
    shown = report({
      drafts: [
        { name: "Draft", row: { method: "POST", url: "https://x.test", body_type: "raw", body: "hi" } },
        { name: "Bad", row: { method: 5 } },
      ],
    });
    render(<LegacyImportNotice />);
    await userEvent.click(await screen.findByRole("button", { name: "Got it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const saved = calls.find((c) => c.cmd === "save_request_drafts");
    expect(saved?.args).toMatchObject({ drafts: [{ name: "Draft" }, { name: "Bad" }] });
    expect(calls.filter((c) => c.cmd === "legacy_import_acknowledge")).toHaveLength(1);
  });
});

describe("draftsFromLegacy", () => {
  it("maps database rows to drafts", () => {
    const { drafts, dropped } = draftsFromLegacy([
      { name: "A", row: { method: "PUT", url: "https://a.test", headers: [{ key: "X", value: "1", enabled: true }] } },
    ]);
    expect(dropped).toBe(0);
    expect(drafts[0]?.draft.method).toBe("PUT");
    expect(drafts[0]?.draft.headers[0]?.key).toBe("X");
  });
});
