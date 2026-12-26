import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend } from "../test/fakeBackend";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { useThemeEffect } from "./theme";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

type ThemeEvent = { payload: "light" | "dark" };
const system = vi.hoisted(() => ({
  dark: true,
  query: new Set<() => void>(),
  window: new Set<(event: ThemeEvent) => void>(),
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    onThemeChanged: async (listener: (event: ThemeEvent) => void) => {
      system.window.add(listener);
      return () => system.window.delete(listener);
    },
  }),
}));

/** The OS switches: both the webview and the Tauri window report it. */
async function systemTurns(theme: "light" | "dark") {
  system.dark = theme === "dark";
  await act(async () => {
    for (const listener of system.query) listener();
    for (const listener of system.window) listener({ payload: theme });
  });
}

const shown = () => document.documentElement.dataset.theme;

beforeEach(() => {
  system.dark = true;
  system.query.clear();
  system.window.clear();
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return system.dark;
    },
    addEventListener: (_: string, listener: () => void) => system.query.add(listener),
    removeEventListener: (_: string, listener: () => void) => system.query.delete(listener),
  }));
});

describe("theme and the system", () => {
  it.each(["dark", "light"] as const)("keeps a chosen %s theme when the system switches", async (themeMode) => {
    const backend = fakeBackend({ themeMode });
    core.invoke.mockImplementation(backend.invoke);
    useSettingsStore.setState({ settings: { ...defaultSettings, themeMode } });
    renderHook(() => useThemeEffect());
    await act(async () => {});
    await systemTurns("light");
    await systemTurns("dark");
    await systemTurns("light");
    expect(shown()).toBe(themeMode);
    await systemTurns("dark");
    expect(shown()).toBe(themeMode);
    expect(backend.stored.themeMode).toBe(themeMode);
  });

  it("follows the system in System mode", async () => {
    core.invoke.mockImplementation(fakeBackend({ themeMode: "system" }).invoke);
    useSettingsStore.setState({ settings: { ...defaultSettings, themeMode: "system" } });
    renderHook(() => useThemeEffect());
    expect(shown()).toBe("dark");
    await systemTurns("light");
    expect(shown()).toBe("light");
    expect(useSettingsStore.getState().settings.themeMode).toBe("system");
  });
});
