import { create } from "zustand";

import type { AppSettings, ThemeMode } from "../../lib/ipc/bindings/settings";
import { getSettings, updateSettings } from "../../lib/ipc/settings";
import { toFailure, type Result } from "../../lib/ipc/result";

export const defaultSettings: AppSettings = {
  themeMode: "dark",
  timeoutSeconds: 30,
  followRedirects: true,
  stackedLayout: true,
  proxyUrl: null,
};

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  load: () => Promise<void>;
  /** Rust validates and stores; the store changes only if that succeeds. */
  update: (change: (current: AppSettings) => AppSettings) => Promise<Result<AppSettings>>;
  setThemeMode: (mode: ThemeMode) => Promise<Result<AppSettings>>;
  toggleTheme: () => Promise<Result<AppSettings>>;
  toggleLayout: () => Promise<Result<AppSettings>>;
  setTimeoutSeconds: (seconds: number) => Promise<Result<AppSettings>>;
  setFollowRedirects: (value: boolean) => Promise<Result<AppSettings>>;
  /** A blank URL turns the proxy off. */
  setProxyUrl: (url: string | null) => Promise<Result<AppSettings>>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: defaultSettings,
  loaded: false,

  load: async () => {
    try {
      set({ settings: await getSettings(), loaded: true });
    } catch (error) {
      // Unreadable settings must not block the app: keep the defaults.
      console.error("Could not load settings", toFailure(error).message);
      set({ loaded: true });
    }
  },

  update: async (change) => {
    const next = change(get().settings);
    const result = await updateSettings(next);
    if (result.ok) set({ settings: result.value });
    return result;
  },

  setThemeMode: (mode) => get().update((s) => ({ ...s, themeMode: mode })),
  toggleTheme: () =>
    get().update((s) => ({ ...s, themeMode: s.themeMode === "dark" ? "light" : "dark" })),
  toggleLayout: () => get().update((s) => ({ ...s, stackedLayout: !s.stackedLayout })),
  setTimeoutSeconds: (seconds) => get().update((s) => ({ ...s, timeoutSeconds: seconds })),
  setFollowRedirects: (value) => get().update((s) => ({ ...s, followRedirects: value })),
  setProxyUrl: (url) => get().update((s) => ({ ...s, proxyUrl: url })),
}));


/** Actions for event handlers; components read state through `useSettingsStore`. */
export function settingsActions() {
  return useSettingsStore.getState();
}
