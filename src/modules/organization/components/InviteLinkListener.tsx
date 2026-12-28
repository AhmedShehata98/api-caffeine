import { useEffect, useRef } from "react";

import { subscribeLinks } from "../../../lib/ipc/links";
import { useSession } from "../../auth/auth";
import { showJoinDialog } from "../store/dialogs";
import { inviteTokenFromUrl } from "../services/inviteLink";

/**
 * Opens the join dialog for an `api-caffeine://invite/<token>` link. A link that arrives
 * while signed out waits until the user has signed in. Mount it above the session gate.
 */
export function InviteLinkListener() {
  const user = useSession();
  const signedIn = user !== null && !user.isAnonymous;
  const signedInNow = useRef(signedIn);
  const waiting = useRef<string | null>(null);

  useEffect(() => {
    signedInNow.current = signedIn;
  }, [signedIn]);

  useEffect(
    () =>
      subscribeLinks((url) => {
        if (inviteTokenFromUrl(url) === null) return;
        if (signedInNow.current) showJoinDialog(url.toString());
        else waiting.current = url.toString();
      }),
    [],
  );

  useEffect(() => {
    const link = waiting.current;
    if (signedIn && link !== null) {
      waiting.current = null;
      showJoinDialog(link);
    }
  }, [signedIn]);

  return null;
}
