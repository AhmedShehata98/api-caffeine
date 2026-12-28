import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend } from "../../../test/fakeBackend";
import { useSettingsStore } from "./settings";
import { defaultSettings } from "../constants/defaults";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

beforeEach(() => {
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
});

describe("settings store", () => {
  it("loads the stored settings", async () => {
    core.invoke.mockImplementation(fakeBackend({ themeMode: "light", timeoutSeconds: 12 }).invoke);
    await useSettingsStore.getState().load();
    const s = useSettingsStore.getState();
    expect(s.loaded).toBe(true);
    expect(s.settings.themeMode).toBe("light");
    expect(s.settings.timeoutSeconds).toBe(12);
  });

  it("keeps the defaults when loading fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    core.invoke.mockRejectedValue("boom");
    await useSettingsStore.getState().load();
    expect(useSettingsStore.getState().loaded).toBe(true);
    expect(useSettingsStore.getState().settings).toEqual(defaultSettings);
  });

  it("changes state only after Rust accepts the update", async () => {
    const backend = fakeBackend();
    core.invoke.mockImplementation(backend.invoke);
    const bad = await useSettingsStore.getState().setTimeoutSeconds(0);
    expect(bad).toEqual({
      ok: false,
      failure: { kind: "validation", message: "Timeout must be between 1 and 300 seconds." },
    });
    expect(useSettingsStore.getState().settings.timeoutSeconds).toBe(30);

    const good = await useSettingsStore.getState().setTimeoutSeconds(45);
    expect(good.ok).toBe(true);
    expect(useSettingsStore.getState().settings.timeoutSeconds).toBe(45);
    expect(backend.stored.timeoutSeconds).toBe(45);
  });

  it("turns an unknown IPC error into a generic failure", async () => {
    core.invoke.mockRejectedValue(new Error("ipc down"));
    const result = await useSettingsStore.getState().toggleLayout();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.message).toBe("Something went wrong. Please try again.");
  });

  it("toggles theme and layout", async () => {
    core.invoke.mockImplementation(fakeBackend().invoke);
    await useSettingsStore.getState().toggleTheme();
    await useSettingsStore.getState().toggleLayout();
    expect(useSettingsStore.getState().settings).toMatchObject({ themeMode: "light", stackedLayout: false });
  });

  it("stores a blank proxy as off", async () => {
    core.invoke.mockImplementation(fakeBackend({ proxyUrl: "http://h:1" }).invoke);
    await useSettingsStore.getState().setProxyUrl("   ");
    expect(useSettingsStore.getState().settings.proxyUrl).toBeNull();
  });
});
