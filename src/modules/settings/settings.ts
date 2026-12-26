/** Public interface of the settings module. Other modules import only this file. */
export type { AppSettings, ThemeMode } from "../../lib/ipc/bindings/settings";
export { SettingsGroup } from "./components/SettingsGroup";
export { settingsRoute, settingsPath } from "./screens/routes";
export { useSettingsStore } from "./store/settings";
