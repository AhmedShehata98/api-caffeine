import { createRoute, type AnyRoute } from "@tanstack/react-router";

import { RequestScreen } from "./RequestScreen";
import { requestPath } from "../constants/paths";

export const requestRoute = <P extends AnyRoute>(parent: P) =>
  createRoute({ getParentRoute: () => parent, path: requestPath, component: RequestScreen });
