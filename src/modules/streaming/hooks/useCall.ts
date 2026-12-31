import { useEffect, useState, useSyncExternalStore } from "react";

import { Call } from "../services/call/call";
import { useCameraOn } from "../store/call";

/**
 * The call of one connection. It ends, and camera and microphone turn off, when
 * `live` goes false or the screen is left.
 */
export function useCall(connectionId: string, live: boolean) {
  const [call] = useState(() => new Call());
  const state = useSyncExternalStore(call.subscribe, call.getState);
  const on = state.own !== null && state.own.getTracks().length > 0;

  useEffect(() => () => call.end(), [call, connectionId]);
  useEffect(() => {
    if (!live) call.end();
  }, [call, live]);
  useEffect(() => {
    useCameraOn.setState({ on });
    return () => useCameraOn.setState({ on: false });
  }, [on]);

  return { call, state };
}
