import { useRouterState } from "@tanstack/react-router";
import { addTransitionType, startTransition, useLayoutEffect, useState } from "react";

import { navigationMotion } from "./navigationMotion";

/**
 * The page to draw, one React Transition behind the router. The router commits synchronously, and
 * `<ViewTransition>` only animates a Transition, so the previous page is held here until ours runs.
 */
export function useShownPage() {
  const routeId = useRouterState({ select: (s) => s.matches.at(-1)?.routeId });
  const pathname = useRouterState({ select: (s) => s.matches.at(-1)?.pathname ?? s.location.pathname });
  const [shown, setShown] = useState({ routeId, pathname });

  useLayoutEffect(() => {
    if (shown.routeId === routeId && shown.pathname === pathname) return;
    // React waits for a running animation before the next one, so a quick second click would lag.
    document.activeViewTransition?.skipTransition();
    startTransition(() => {
      const motion = navigationMotion(shown.pathname, pathname);
      if (motion) addTransitionType(motion);
      setShown({ routeId, pathname });
    });
  }, [shown, routeId, pathname]);

  return shown;
}
