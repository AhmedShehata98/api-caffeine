import { beforeEach, describe, expect, it, vi } from "vitest";

import { useLabPreferences } from "./preferences";
import { defaultLabPreferences } from "../constants/preferences";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

beforeEach(() => {
  core.invoke.mockReset();
  useLabPreferences.setState({ loaded: false, prefs: defaultLabPreferences });
});

describe("MCP Lab preferences", () => {
  it("loads what Rust holds and marks itself loaded", async () => {
    core.invoke.mockResolvedValue({ ...defaultLabPreferences, sidebarRatio: 0.4 });
    await useLabPreferences.getState().load();
    expect(useLabPreferences.getState()).toMatchObject({ loaded: true, prefs: { sidebarRatio: 0.4 } });
  });

  it("still loads with the defaults when Rust cannot answer", async () => {
    core.invoke.mockRejectedValue({ kind: "storage", message: "no" });
    await useLabPreferences.getState().load();
    expect(useLabPreferences.getState()).toMatchObject({ loaded: true, prefs: defaultLabPreferences });
  });

  it("shows a change at once and keeps the value Rust returns", async () => {
    let finish: (value: unknown) => void = () => {};
    core.invoke.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const saving = useLabPreferences.getState().update({ sidebarRatio: 0.9 });
    expect(useLabPreferences.getState().prefs.sidebarRatio).toBe(0.9);
    finish({ ...defaultLabPreferences, sidebarRatio: 0.55 });
    await saving;
    expect(useLabPreferences.getState().prefs.sidebarRatio).toBe(0.55);
    expect(core.invoke.mock.calls[0]![1]).toEqual({
      patch: { monitorPinned: null, confirmDestructiveTools: null, sidebarRatio: 0.9, rawToolEditor: null },
    });
  });

  it("puts the old value back when it cannot be saved", async () => {
    core.invoke.mockRejectedValue({ kind: "storage", message: "Could not save MCP Lab preferences." });
    const saved = await useLabPreferences.getState().update({ confirmDestructiveTools: false });
    expect(saved.ok).toBe(false);
    expect(useLabPreferences.getState().prefs.confirmDestructiveTools).toBe(true);
  });
});
