import type { AppSettings } from "../../../lib/ipc/bindings/settings";

export const defaultSettings: AppSettings = {
  themeMode: "dark",
  timeoutSeconds: 30,
  followRedirects: true,
  stackedLayout: true,
  proxyUrl: null,
};
