/** Public interface of the settings module. Other modules import only this file. */
export type { AppSettings, ThemeMode } from "../../lib/ipc/bindings/settings";
export { SettingsGroup } from "./SettingsGroup";
export { settingsRoute, settingsPath } from "./routes";
export { connectionStatus, recheckConnection, useSettingsStore, watchNetworkStatus } from "./store";
export type { ConnectionStatus } from "./store";
