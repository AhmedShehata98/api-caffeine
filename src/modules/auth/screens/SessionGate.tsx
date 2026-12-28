import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode } from "react";

import { AuthScreen } from "./AuthScreen";
import { startSession } from "../services/startSession";
import { useSessionStore } from "../hooks/useSessionStore";
import { ErrorView, LoadingView } from "../../../components/StateView";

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

  useEffect(() => startSession(), []);

  const user = session.user;
  useEffect(() => {
    const now = signedIn(user);
    // Signed out, maybe from elsewhere: close what belonged to that user.
    if (wasSignedIn.current && !now && session.status === "ready") void router.navigate({ to: "/collections" });
    wasSignedIn.current = now;
  }, [user, session.status, router]);

  if (session.status === "loading") {
    return (
      <div className="flex h-full items-center justify-center" role="status">
        <LoadingView label="Loading account" />
      </div>
    );
  }
  if (session.status === "error") {
    return (
      <main className="flex h-full items-center justify-center">
        <ErrorView message={session.failure.message} onRetry={retry} />
      </main>
    );
  }
  return signedIn(user) ? <>{children}</> : <AuthScreen />;
}
