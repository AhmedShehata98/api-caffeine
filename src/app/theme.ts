import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

import type { ThemeMode } from "../modules/settings/settings";
import { useSettingsStore } from "../modules/settings/settings";

export type ResolvedTheme = "dark" | "light";

export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (mode === "system") return systemDark ? "dark" : "light";
  return mode;
}

/** Keeps `<html data-theme>` in step with the setting and the OS preference. */
export function useThemeEffect() {
  const mode = useSettingsStore((s) => s.settings.themeMode);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(mode, query.matches);
    };
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [mode]);

  // When the OS theme changes, store it as the mode ("system" already follows it).
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    try {
      void getCurrentWindow()
        .onThemeChanged(({ payload }) => {
          if (useSettingsStore.getState().settings.themeMode === "system") return;
          void useSettingsStore.getState().setThemeMode(payload);
        })
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch(() => {});
    } catch {
      // Not running inside Tauri (tests, browser): nothing to watch.
    }
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);
}
