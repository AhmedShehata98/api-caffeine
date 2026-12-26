import { create } from "zustand";

import type { AppSettings, ThemeMode } from "../../../lib/ipc/bindings/settings";
import { checkInternet, checkSupabase } from "../../../lib/ipc/connectivity";
import { readSupabaseConfig } from "../../../lib/supabase/client";
import { getSettings, updateSettings } from "../../../lib/ipc/settings";
import { toFailure, type Result } from "../../../lib/ipc/result";
import { getCurrentWindow } from "@tauri-apps/api/window";

export const defaultSettings: AppSettings = {
  themeMode: "dark",
  timeoutSeconds: 30,
  followRedirects: true,
  stackedLayout: true,
  proxyUrl: null,
};

/** The OS theme as reported by the window; dark when it cannot be read (e.g. outside Tauri). */
async function systemThemeMode(): Promise<ThemeMode> {
  try {
    return (await getCurrentWindow().theme()) === "light" ? "light" : "dark";
  } catch {
    return defaultSettings.themeMode;
  }
}

interface SettingsState {
  settings: AppSettings;
  loaded: boolean;
  /** Live connection state; not persisted, so it is not part of `AppSettings`. */
  networkOnline: boolean;
  /** `null` until Supabase has been checked (or when the build has no Supabase values). */
  supabaseUp: boolean | null;
  setNetworkOnline: (online: boolean) => void;
  setSupabaseUp: (up: boolean | null) => void;
  load: () => Promise<void>;
  /** Rust validates and stores; the store changes only if that succeeds. */
  update: (
    change: (current: AppSettings) => AppSettings,
  ) => Promise<Result<AppSettings>>;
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
  networkOnline: typeof navigator === "undefined" ? true : navigator.onLine,
  supabaseUp: null,
  setNetworkOnline: (online) => set({ networkOnline: online }),
  setSupabaseUp: (up) => set({ supabaseUp: up }),

  load: async () => {
    try {
      set({ settings: await getSettings(), loaded: true });
    } catch (error) {
      // Unreadable settings must not block the app: keep the defaults,
      // but start in the system theme.
      console.error("Could not load settings", toFailure(error).message);
      const themeMode = await systemThemeMode();
      set({
        settings: {
          ...defaultSettings,
          themeMode: themeMode ?? defaultSettings.themeMode,
        },
        loaded: true,
      });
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
    get().update((s) => ({
      ...s,
      themeMode: s.themeMode === "dark" ? "light" : "dark",
    })),
  toggleLayout: () =>
    get().update((s) => ({ ...s, stackedLayout: !s.stackedLayout })),
  setTimeoutSeconds: (seconds) =>
    get().update((s) => ({ ...s, timeoutSeconds: seconds })),
  setFollowRedirects: (value) =>
    get().update((s) => ({ ...s, followRedirects: value })),
  setProxyUrl: (url) => get().update((s) => ({ ...s, proxyUrl: url })),
}));

export type ConnectionStatus = "offline" | "online" | "ready";

/** Offline: no internet, or Supabase down. Ready: both work. Online: internet, Supabase not confirmed yet. */
export function connectionStatus(internet: boolean, supabase: boolean | null): ConnectionStatus {
  if (!internet || supabase === false) return "offline";
  return supabase === true ? "ready" : "online";
}

const NETWORK_RECHECK_MS = 30_000;

let recheckNow: () => Promise<void> = async () => {};

/** Asks again now whether the internet and Supabase answer (the "Try again" button). */
export function recheckConnection(): Promise<void> {
  return recheckNow();
}

/**
 * Keeps `networkOnline` true only when the internet really answers: the browser says
 * whether an interface is up, and Rust pings the probe URL to confirm. Returns the
 * function that stops it.
 */
export function watchNetworkStatus(): () => void {
  const { setNetworkOnline, setSupabaseUp } = useSettingsStore.getState();
  let stopped = false;
  const refresh = async () => {
    if (!navigator.onLine) return setNetworkOnline(false);
    const reachable = await checkInternet();
    // A slow ping must not overwrite an offline event that arrived meanwhile.
    if (stopped || !navigator.onLine) return;
    setNetworkOnline(reachable);
    const config = readSupabaseConfig();
    if (!reachable || !config) return setSupabaseUp(null);
    const up = await checkSupabase(config.url, config.anonKey);
    if (!stopped && navigator.onLine) setSupabaseUp(up);
  };
  const goOffline = () => setNetworkOnline(false);
  const goOnline = () => void refresh();
  recheckNow = refresh;
  void refresh();
  const timer = setInterval(goOnline, NETWORK_RECHECK_MS);
  window.addEventListener("online", goOnline);
  window.addEventListener("offline", goOffline);
  return () => {
    stopped = true;
    recheckNow = async () => {};
    clearInterval(timer);
    window.removeEventListener("online", goOnline);
    window.removeEventListener("offline", goOffline);
  };
}

/** Actions for event handlers; components read state through `useSettingsStore`. */
export function settingsActions() {
  return useSettingsStore.getState();
}
