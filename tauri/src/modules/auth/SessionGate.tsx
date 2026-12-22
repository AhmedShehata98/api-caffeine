import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import { AuthScreen } from "./AuthScreen";
import { getAuthRepository, useSessionStore } from "./session";
import { showFailure } from "../../lib/ui/toast";
import { subscribeLinks } from "../../lib/ipc/links";
import { getSessionStore } from "./session";

const signedIn = (user: { isAnonymous: boolean } | null) => user !== null && !user.isAnonymous;

/**
 * Shows `children` to a signed-in user and the sign-in screen to everyone else.
 * The link and error listeners sit above both, so a failed GitHub redirect that
 * arrives while signed out is not lost.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const session = useSessionStore((s) => s.session);
  const retry = useSessionStore((s) => s.retry);
  const router = useRouter();
  const wasSignedIn = useRef(false);

  useEffect(() => {
    getSessionStore().getState().start();
    const repository = getAuthRepository();
    const stopErrors = repository.onCallbackError(showFailure);
    const stopLinks = subscribeLinks((url) => repository.handleCallback(url));
    return () => {
      stopErrors();
      stopLinks();
    };
  }, []);

  const user = session.user;
  useEffect(() => {
    const now = signedIn(user);
    // Signed out, maybe from elsewhere: close what belonged to that user.
    if (wasSignedIn.current && !now && session.status === "ready") void router.navigate({ to: "/collections" });
    wasSignedIn.current = now;
  }, [user, session.status, router]);

  if (session.status === "loading") {
    return (
      <div className="flex h-full items-center justify-center text-on-surface-variant" role="status">
        Loading account
      </div>
    );
  }
  if (session.status === "error") {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3" role="alert">
        <p>{session.failure.message}</p>
        <button type="button" onClick={retry} className="rounded-full border border-outline px-5 py-2 hover:bg-surface-highest">
          Retry
        </button>
      </div>
    );
  }
  return signedIn(user) ? <>{children}</> : <AuthScreen />;
}
