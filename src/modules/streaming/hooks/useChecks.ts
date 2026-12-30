import { useEffect, useMemo, useState } from "react";

import { checkStream, type StreamCheckResult } from "../../../lib/ipc/stream";
import {
  closeOutcome,
  coreChecks,
  deliveryOutcome,
  type CheckOutcome,
  type ConnectionCheck,
} from "../services/checks";
import type { Delivery } from "../services/delivery";
import { isOpen, type Session } from "../store/sessions";

/** How often a live session is looked at again: deadlines pass without a message. */
const intervalMs = 500;

/** The result of each check, by its ID. A check without one is still waiting. */
export function useChecks(
  connectionId: string,
  session: number,
  checks: ConnectionCheck[],
  live: Session | undefined,
  deliveries: Map<number, Delivery[]>,
): Map<string, CheckOutcome> {
  const core = useMemo(() => JSON.stringify(coreChecks(checks)), [checks]);
  const open = live !== undefined && isOpen(live.status);
  const [answered, setAnswered] = useState<{ session: number; results: StreamCheckResult[] } | null>(null);

  useEffect(() => {
    const list = JSON.parse(core) as ReturnType<typeof coreChecks>;
    if (list.length === 0) return undefined;
    let stale = false;
    const ask = () =>
      void checkStream(connectionId, session, list).then((result) => {
        if (!stale && result.ok) setAnswered({ session, results: result.value });
      });
    ask();
    const timer = open ? setInterval(ask, intervalMs) : undefined;
    return () => {
      stale = true;
      clearInterval(timer);
    };
  }, [connectionId, session, core, open]);

  const outcomes = new Map<string, CheckOutcome>(
    answered?.session === session ? answered.results.map((r) => [r.id, r]) : [],
  );
  for (const { id, rule } of checks) {
    if (rule?.type === "delivery") {
      outcomes.set(id, deliveryOutcome(rule.withinMs, deliveries, live?.statuses.length ?? 1));
    } else if (rule?.type === "closeCode") {
      outcomes.set(id, closeOutcome(rule.code, live?.statuses ?? []));
    }
  }
  return outcomes;
}
