import { createRoute, type AnyRoute } from "@tanstack/react-router";

import { EnvironmentsScreen } from "./EnvironmentsScreen";

export const environmentsPath = "/environments";

export const environmentsRoute = <P extends AnyRoute>(parent: P) =>
  createRoute({
    getParentRoute: () => parent,
    path: environmentsPath,
    component: EnvironmentsScreen,
  });
