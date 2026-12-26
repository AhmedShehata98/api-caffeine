import { useMemo } from "react";

import { type ToolWork, fresh, useToolWork } from "../store/toolWork";

/** The work of this server's current connection. */
export function useWork(serverId: string, connection: number): ToolWork {
  const found = useToolWork((s) => (s.work[serverId]?.connection === connection ? s.work[serverId] : undefined));
  return useMemo(() => found ?? fresh(connection), [found, connection]);
}
