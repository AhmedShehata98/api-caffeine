import { useEffect, useMemo, useRef } from "react";

/**
 * Lets an async step ask, after an await, whether the screen is still there
 * and whether the user cancelled meanwhile. These facts never affect drawing,
 * so they live outside React state. `onUnmount` runs when the screen goes away.
 */
export function useLive(onUnmount: () => void) {
  const state = useRef({ mounted: true, cancelled: false });
  const leave = useRef(onUnmount);
  useEffect(() => {
    leave.current = onUnmount;
  });
  useEffect(() => {
    const flags = state.current;
    const leaveRef = leave;
    flags.mounted = true;
    return () => {
      flags.mounted = false;
      leaveRef.current();
    };
  }, []);
  return useMemo(
    () => ({
      isMounted: () => state.current.mounted,
      isCancelled: () => state.current.cancelled,
      setCancelled: (value: boolean) => {
        state.current.cancelled = value;
      },
    }),
    [],
  );
}
