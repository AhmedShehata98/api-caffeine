import { showFailure } from "../../../components/toast/toast";
import { subscribeLinks } from "../../../lib/ipc/links";
import { getAuthRepository, getSessionStore } from "./instance";

/** Restores the session and listens for sign-in links and errors. Returns the function that stops listening. */
export function startSession(): () => void {
  getSessionStore().getState().start();
  const repository = getAuthRepository();
  const stopErrors = repository.onCallbackError(showFailure);
  const stopLinks = subscribeLinks((url) => repository.handleCallback(url));
  return () => {
    stopErrors();
    stopLinks();
  };
}
