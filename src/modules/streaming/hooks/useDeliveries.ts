import { useEffect, useState } from "react";

import type { StreamRow } from "../../../lib/ipc/stream";
import { deliveriesOf, deliveryLimitMs, type Delivery } from "../services/delivery";
import { isOpen, type Session } from "../store/sessions";

/** Delivery of each sent message, looked at again when the next wait runs out. */
export function useDeliveries(rows: StreamRow[], session: Session | undefined, count: number) {
  const [now, setNow] = useState(() => Date.now());
  const deliveries =
    session && count > 1
      ? deliveriesOf(rows, {
          count,
          elapsed: now - session.startedAt,
          over: !isOpen(session.status),
          live: session.statuses.map((status) => status.state === "live"),
        })
      : new Map<number, Delivery[]>();
  const waiting = rows.find((row) => deliveries.get(row.sequence)?.some((d) => d.state === "waiting"));
  const due = session && waiting ? session.startedAt + waiting.atMs + deliveryLimitMs : null;
  useEffect(() => {
    if (due === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  }, [due]);
  return deliveries;
}
