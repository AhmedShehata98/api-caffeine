import { createRoute, type AnyRoute } from "@tanstack/react-router";

import { SettingsScreen } from "./SettingsScreen";

export const settingsPath = "/settings";

export const settingsRoute = <P extends AnyRoute>(parent: P) =>
  createRoute({ getParentRoute: () => parent, path: settingsPath, component: SettingsScreen });
