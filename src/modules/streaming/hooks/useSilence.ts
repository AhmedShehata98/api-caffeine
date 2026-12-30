import { useEffect, useState } from "react";

import type { Session } from "../store/sessions";

/** Seconds since something last arrived, once that is longer than the notice asks for. */
export function useSilence(session: Session | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  const live = session?.status.state === "live";
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (!session || !live) return null;
  const seconds = Math.floor((now - session.lastAt) / 1000);
  return seconds >= session.applied.silenceSeconds ? seconds : null;
}
