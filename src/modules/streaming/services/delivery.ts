import type { StreamRow } from "../../../lib/ipc/stream";

/** A message not there after this long counts as not delivered. */
export const deliveryLimitMs = 5000;

export type Delivery = { participant: number } & (
  | { state: "delivered"; ms: number }
  | { state: "waiting" | "missed" | "offline" | "unknown" }
);

export const duration = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** A message a participant sent, and the rows in which it came back. */
export interface Exchange {
  row: StreamRow;
  /** Who was connected when it went out. */
  online: boolean[];
  /** The first copy each participant received, the sender's own included. */
  copies: Map<number, StreamRow>;
}

/** Finds each sent message's copies by the ID it carries. `online` is who was connected at the first row. */
export function exchangesOf(rows: StreamRow[], online: boolean[] = []) {
  const now = [...online];
  const sent: Exchange[] = [];
  const byId = new Map<string, Exchange>();
  /** Copies logged before the message itself was. */
  const early = new Map<string, Map<number, StreamRow>>();
  let returnsIds = false;
  let lastReceived = -1;
  for (const row of rows) {
    if (row.kind === "open") now[row.participant] = true;
    else if (row.kind === "close" || row.kind === "drop") now[row.participant] = false;
    if (row.item?.type !== "chat") continue;
    const { id } = row.item;
    if (row.direction === "received") lastReceived = row.sequence;
    if (id === null) continue;
    if (row.direction === "sent") {
      const one: Exchange = { row, online: [...now], copies: early.get(id) ?? new Map<number, StreamRow>() };
      returnsIds ||= one.copies.size > 0;
      early.delete(id);
      sent.push(one);
      byId.set(id, one);
      continue;
    }
    const one = byId.get(id);
    if (one) {
      returnsIds = true;
      if (!one.copies.has(row.participant)) one.copies.set(row.participant, row);
    } else {
      early.set(id, (early.get(id) ?? new Map<number, StreamRow>()).set(row.participant, row));
    }
  }
  return { sent, returnsIds, lastReceived };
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
  const { sent, returnsIds, lastReceived } = exchangesOf(rows, connectedAtFirst(rows, options));

  return new Map(
    sent.map(({ row, online, copies }) => {
      const deliveries: Delivery[] = [];
      for (let participant = 0; participant < options.count; participant++) {
        if (participant === row.participant) continue;
        const copy = copies.get(participant);
        if (copy) {
          deliveries.push({ participant, state: "delivered", ms: Math.max(0, copy.atMs - row.atMs) });
        } else if (!online[participant]) {
          deliveries.push({ participant, state: "offline" });
        } else if (!options.over && options.elapsed - row.atMs < deliveryLimitMs) {
          deliveries.push({ participant, state: "waiting" });
        } else {
          // A server that gives messages IDs of its own leaves nothing to match them by.
          const unmatched = !returnsIds && lastReceived > row.sequence;
          deliveries.push({ participant, state: unmatched ? "unknown" : "missed" });
        }
      }
      return [row.sequence, deliveries];
    }),
  );
}
