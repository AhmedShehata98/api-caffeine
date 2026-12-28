import { useMemo } from "react";

import { type SessionWork, fresh, useSessionWork } from "../store/sessionWork";

/** The work of this server's current connection. */
export function useSession(serverId: string, connection: number): SessionWork {
  const found = useSessionWork((s) => (s.work[serverId]?.connection === connection ? s.work[serverId] : undefined));
  return useMemo(() => found ?? fresh(connection), [found, connection]);
}
