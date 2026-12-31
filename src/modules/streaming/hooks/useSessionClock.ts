import { useEffect, useState } from "react";

/** Milliseconds since `startedAt`, moving while `running`, else fixed at `endedAt`. */
export function useSessionClock(startedAt: number, endedAt: number, running: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => {
      // Nothing is drawn while the window is hidden.
      if (!document.hidden) setNow(Date.now());
    }, 250);
    return () => clearInterval(timer);
  }, [running]);
  return Math.max(0, (running ? Math.max(now, endedAt) : endedAt) - startedAt);
}
