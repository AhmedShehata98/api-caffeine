import { createRoute, redirect, type AnyRoute } from "@tanstack/react-router";

import { connectionPath, streamingPath } from "../constants/paths";
import { useStreamView } from "../store/view";
import { ConnectionScreen } from "./ConnectionScreen";
import { StreamingHomeScreen } from "./StreamingHomeScreen";

export const streamingRoutes = <P extends AnyRoute>(parent: P) =>
  [
    createRoute({
      getParentRoute: () => parent,
      path: streamingPath,
      beforeLoad: () => {
        const { protocol, lastIds } = useStreamView.getState();
        const connectionId = lastIds[protocol];
        if (connectionId) throw redirect({ to: connectionPath, params: { protocol, connectionId } });
        throw redirect({ to: "/streaming/$protocol", params: { protocol } });
      },
    }),
    createRoute({ getParentRoute: () => parent, path: "/streaming/$protocol", component: StreamingHomeScreen }),
    createRoute({ getParentRoute: () => parent, path: connectionPath, component: ConnectionScreen }),
  ] as const;
