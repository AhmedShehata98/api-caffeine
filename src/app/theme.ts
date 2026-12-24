import { useEffect } from "react";

import type { ThemeMode } from "../modules/settings/settings";
import { useSettingsStore } from "../modules/settings/settings";

export type ResolvedTheme = "dark" | "light";

export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (mode === "system") return systemDark ? "dark" : "light";
  return mode;
}

/** Keeps `<html data-theme>` in step with the setting. Only System mode follows the OS. */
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
}
