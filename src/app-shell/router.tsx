import { createMemoryHistory, createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router";

import { environmentsRoute } from "../modules/environments/environments";
import { mcpLabRoute } from "../modules/mcp_lab/mcp_lab";
import { pipelinesRoute } from "../modules/pipelines/pipelines";
import { requestRoute } from "../modules/requests/requests";
import { settingsRoute } from "../modules/settings/settings";
import { streamingRoutes } from "../modules/streaming/streaming";
import { UpdatesSection } from "../modules/updates/updates";
import { SessionGate } from "../modules/auth/auth";
import { InviteLinkListener } from "../modules/organization/organization";
import { AppShell } from "./AppShell";
import { ConnectivityGate } from "./ConnectivityGate";
import { OrganizationScreen, organizationPath } from "./screens/OrganizationScreen";
import { CollectionOverviewScreen } from "./screens/CollectionOverviewScreen";
import { WelcomeScreen } from "./screens/WelcomeScreen";
import { confirmLeavingSession } from "./unsavedWork";

// A desktop webview has no address bar, so history lives in memory (D12).
function Root() {
  return (
    <>
      <InviteLinkListener />
      <ConnectivityGate>
        <SessionGate>
          <AppShell />
        </SessionGate>
      </ConnectivityGate>
    </>
  );
}

const rootRoute = createRootRoute({ component: Root });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/collections" });
  },
});

const collectionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/collections",
  component: WelcomeScreen,
});

const collectionOverviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/collections/$collectionId",
  component: CollectionOverviewScreen,
});

const organizationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: organizationPath,
  component: OrganizationScreen,
});

const Updates = () => <UpdatesSection confirmLeaving={confirmLeavingSession} />;

const routeTree = rootRoute.addChildren([
  indexRoute,
  collectionsRoute,
  collectionOverviewRoute,
  organizationRoute,
  requestRoute(rootRoute),
  environmentsRoute(rootRoute),
  pipelinesRoute(rootRoute),
  mcpLabRoute(rootRoute),
  ...streamingRoutes(rootRoute),
  settingsRoute(rootRoute, Updates),
]);

export function createAppRouter(initialPath = "/collections") {
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

export const router = createAppRouter();

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
