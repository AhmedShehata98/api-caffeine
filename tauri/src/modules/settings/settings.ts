/** Public interface of the settings module. Other modules import only this file. */
export type { AppSettings, ThemeMode } from "../../lib/ipc/bindings/settings";
export { settingsRoute, settingsPath } from "./routes";
export { useSettingsStore } from "./store";
