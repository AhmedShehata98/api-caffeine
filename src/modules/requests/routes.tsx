import { createRoute, type AnyRoute } from "@tanstack/react-router";

import { RequestScreen } from "./RequestScreen";

export const requestPath = "/request";

export const requestRoute = <P extends AnyRoute>(parent: P) =>
  createRoute({ getParentRoute: () => parent, path: requestPath, component: RequestScreen });
