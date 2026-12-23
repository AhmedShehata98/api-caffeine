import { createRoute, type AnyRoute } from "@tanstack/react-router";

import { PipelinesScreen } from "./PipelinesScreen";

export const pipelinesPath = "/pipelines";

export const pipelinesRoute = <P extends AnyRoute>(parent: P) =>
  createRoute({
    getParentRoute: () => parent,
    path: pipelinesPath,
    component: PipelinesScreen,
  });
