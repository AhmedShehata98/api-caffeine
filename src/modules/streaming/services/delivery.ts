import type { StreamRow } from "../../../lib/ipc/stream";

/** A message not there after this long counts as not delivered. */
export const deliveryLimitMs = 5000;

export type Delivery = { participant: number } & (
  | { state: "delivered"; ms: number }
  | { state: "waiting" | "missed" | "offline" | "unknown" }
);

interface Sent {
  sequence: number;
  atMs: number;
  from: number;
  /** Who was connected when it went out. */
  online: boolean[];
  received: Map<number, number>;
}

interface Options {
  count: number;
  /** Milliseconds since the session began. */
  elapsed: number;
  /** Nothing more can arrive. */
  over: boolean;
  /** Who is connected now, for those no row says anything about. */
  live: boolean[];
}

/** Whether each was connected before the first row that says so. */
function connectedAtFirst(rows: StreamRow[], { count, live }: Options): boolean[] {
  return Array.from({ length: count }, (_, participant) => {
    const first = rows.find(
      (row) => row.participant === participant && (row.kind === "open" || row.kind === "close" || row.kind === "drop"),
    );
    return first ? first.kind !== "open" : (live[participant] ?? false);
  });
}

/** For each message a participant sent, when the others got it. Told apart by the ID it carries. */
export function deliveriesOf(rows: StreamRow[], options: Options): Map<number, Delivery[]> {
  const online = connectedAtFirst(rows, options);
  const sent: Sent[] = [];
  const byId = new Map<string, Sent>();
  /** Copies logged before the message itself was. */
  const early = new Map<string, Map<number, number>>();
  let returnsIds = false;
  let lastReceived = -1;
  for (const row of rows) {
    if (row.kind === "open") online[row.participant] = true;
    else if (row.kind === "close" || row.kind === "drop") online[row.participant] = false;
    if (row.item?.type !== "chat") continue;
    const { id } = row.item;
    if (row.direction === "received") lastReceived = row.sequence;
    if (id === null) continue;
    if (row.direction === "sent") {
      const one: Sent = {
        sequence: row.sequence,
        atMs: row.atMs,
        from: row.participant,
        online: [...online],
        received: early.get(id) ?? new Map<number, number>(),
      };
      returnsIds ||= one.received.size > 0;
      early.delete(id);
      sent.push(one);
      byId.set(id, one);
      continue;
    }
    const one = byId.get(id);
    if (one) {
      returnsIds = true;
      if (!one.received.has(row.participant)) one.received.set(row.participant, row.atMs);
    } else {
      early.set(id, (early.get(id) ?? new Map<number, number>()).set(row.participant, row.atMs));
    }
  }

  return new Map(
    sent.map((one) => {
      const deliveries: Delivery[] = [];
      for (let participant = 0; participant < options.count; participant++) {
        if (participant === one.from) continue;
        const at = one.received.get(participant);
        if (at !== undefined) {
          deliveries.push({ participant, state: "delivered", ms: Math.max(0, at - one.atMs) });
        } else if (!one.online[participant]) {
          deliveries.push({ participant, state: "offline" });
        } else if (!options.over && options.elapsed - one.atMs < deliveryLimitMs) {
          deliveries.push({ participant, state: "waiting" });
        } else {
          // A server that gives messages IDs of its own leaves nothing to match them by.
          const unmatched = !returnsIds && lastReceived > one.sequence;
          deliveries.push({ participant, state: unmatched ? "unknown" : "missed" });
        }
      }
      return [one.sequence, deliveries];
    }),
  );
}
