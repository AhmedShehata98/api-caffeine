import type { StreamRow } from "../../../lib/ipc/stream";

/** Messages of one type closer together than this are one run of chunks. */
const runGapMs = 1_000;
/** A silence longer than this is labelled. */
export const quietMs = 4_000;

export type FlowItem =
  /** Messages or comments of one type that followed each other; often just one. */
  | { kind: "run"; key: string; type: string; rows: StreamRow[] }
  /** A drop, a wait or a resume. */
  | { kind: "note"; key: string; row: StreamRow }
  | { kind: "quiet"; key: string; ms: number };

/** An event's name; a WebSocket message has none, so it goes by what it holds. */
export const typeOf = (row: StreamRow): string | null => {
  if (row.kind === "comment") return "comment";
  if (row.kind !== "message") return null;
  if (row.format === "binary") return "binary";
  return row.event ?? "message";
};

/**
 * The acknowledgement, or its absence, of each sent event, by the event's row. The
 * numbers start again with each session, so the nearest one before is meant.
 */
export function acknowledgements(rows: StreamRow[]): Map<number, StreamRow> {
  const sent = new Map<string, number>();
  const answers = new Map<number, StreamRow>();
  for (const row of rows) {
    if (row.eventId === null) continue;
    const key = `${row.participant}/${row.eventId}`;
    if (row.kind === "message" && row.direction === "sent") sent.set(key, row.sequence);
    else if (row.kind === "ack" || row.kind === "noAck") {
      const event = sent.get(key);
      if (event !== undefined) answers.set(event, row);
    }
  }
  return answers;
}

/** "ack 32 ms", or that none came. */
export const ackText = (event: StreamRow, answer: StreamRow): string =>
  answer.kind === "ack" ? `ack ${Math.max(0, answer.atMs - event.atMs)} ms` : "no ack";

/** `paired` rows are shown on another's row; `solo` rows have such arrows, so they join no run. */
export function toFlow(
  rows: StreamRow[],
  paired: ReadonlySet<number> = new Set(),
  solo: ReadonlySet<number> = new Set(),
): FlowItem[] {
  const items: FlowItem[] = [];
  let previous: StreamRow | undefined;
  for (const row of rows) {
    if (paired.has(row.sequence)) continue;
    const gap = previous ? row.atMs - previous.atMs : 0;
    const type = typeOf(row);
    // A wait is planned silence, so it is not labelled twice.
    if (gap > quietMs && previous?.kind !== "wait") items.push({ kind: "quiet", key: `quiet-${row.sequence}`, ms: gap });
    const last = items.at(-1);
    if (type === null) items.push({ kind: "note", key: `row-${row.sequence}`, row });
    else if (last?.kind === "run" && !solo.has(row.sequence) && !solo.has(last.rows[0]?.sequence ?? -1) && last.type === type && last.rows[0]?.direction === row.direction && last.rows[0].participant === row.participant && row.eventId === null && last.rows[0].eventId === null && gap < runGapMs) {
      last.rows.push(row);
    }
    else items.push({ kind: "run", key: `row-${row.sequence}`, type, rows: [row] });
    previous = row;
  }
  return items;
}

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(3)} s`;

/** What a run of several says in one line: "118 chunks · 18/s". */
export function runSummary(type: string, rows: StreamRow[], noun = "chunks"): string {
  const count = `${rows.length} ${type === "comment" ? "comments" : noun}`;
  const span = (rows.at(-1)?.atMs ?? 0) - (rows[0]?.atMs ?? 0);
  if (rows.length < 3 || span <= 0) return count;
  const rate = ((rows.length - 1) * 1000) / span;
  return `${count} · ${rate < 10 ? rate.toFixed(1) : Math.round(rate)}/s`;
}
