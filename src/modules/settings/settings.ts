/** Public interface of the settings module. Other modules import only this file. */
export type { AppSettings, ThemeMode } from "../../lib/ipc/bindings/settings";
export { SettingsGroup } from "./components/SettingsGroup";
export { settingsRoute, settingsPath } from "./screens/routes";
export { connectionStatus, recheckConnection, useSettingsStore, watchNetworkStatus } from "./store/settings";
export type { ConnectionStatus } from "./store/settings";
