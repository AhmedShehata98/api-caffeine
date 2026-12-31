import type { StreamRow, StreamUsage } from "../../../lib/ipc/stream";

/** A gap this long between two pieces of the answer is marked in the text. */
const pauseMs = 1_000;

export type AnswerPart = { sequence: number; text: string } | { sequence: number; pauseMs: number };

export interface Answer {
  parts: AnswerPart[];
  reasoning: string;
  usage: StreamUsage;
  /** The format's end marker arrived. */
  ended: boolean;
  firstTextMs: number | null;
  lastMs: number | null;
  chunks: number;
  chunksPerSecond: number | null;
}

/** Joins what each message adds into the answer as a reader would see it. */
export function foldAnswer(rows: StreamRow[]): Answer {
  const parts: AnswerPart[] = [];
  const usage: StreamUsage = { input: null, output: null };
  let reasoning = "";
  let ended = false;
  let firstTextMs: number | null = null;
  let previous: number | null = null;
  let lastMs: number | null = null;
  let chunks = 0;
  for (const row of rows) {
    const item = row.item;
    if (item?.type !== "answer") continue;
    reasoning += item.reasoning;
    usage.input = item.usage?.input ?? usage.input;
    usage.output = item.usage?.output ?? usage.output;
    ended ||= item.end;
    lastMs = row.atMs;
    if (item.text === "") continue;
    if (previous !== null && row.atMs - previous > pauseMs) parts.push({ sequence: row.sequence, pauseMs: row.atMs - previous });
    parts.push({ sequence: row.sequence, text: item.text });
    firstTextMs ??= row.atMs;
    previous = row.atMs;
    chunks += 1;
  }
  const span = previous !== null && firstTextMs !== null ? previous - firstTextMs : 0;
  return {
    parts,
    reasoning,
    usage,
    ended,
    firstTextMs,
    lastMs,
    chunks,
    chunksPerSecond: span > 0 ? ((chunks - 1) * 1000) / span : null,
  };
}
