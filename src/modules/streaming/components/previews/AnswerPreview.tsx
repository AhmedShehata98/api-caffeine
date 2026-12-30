import { Clock } from "lucide-react";

import type { StreamRow } from "../../../../lib/ipc/stream";
import { foldAnswer } from "../../services/answer";

interface Props {
  rows: StreamRow[];
  selected: number | null;
  /** The stream is over, so no more is coming. */
  over: boolean;
  /** More text can still arrive. */
  live: boolean;
  /** The format has an end marker, so its absence means something. */
  marked: boolean;
}

const duration = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="order-2 truncate text-xs text-on-surface-variant">{label}</dt>
      <dd className="truncate font-headline text-[2.25rem] leading-11 tabular-nums">{value}</dd>
    </div>
  );
}

/** The chunks joined into an answer. Text only: nothing in it is loaded or run. */
export function AnswerPreview({ rows, selected, over, live, marked }: Props) {
  const answer = foldAnswer(rows);
  const text = answer.parts.some((part) => "text" in part);
  const { input, output } = answer.usage;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <dl className="mx-auto flex w-full max-w-[calc(66ch+2.5rem)] shrink-0 flex-wrap gap-x-9 gap-y-2 px-5 pt-1 pb-2.5">
        <Figure label="To first text" value={duration(answer.firstTextMs)} />
        <Figure label="Chunks a second" value={answer.chunksPerSecond === null ? "–" : answer.chunksPerSecond.toFixed(0)} />
        <Figure label="Total" value={duration(answer.lastMs)} />
      </dl>
      <div
        tabIndex={0}
        role="group"
        aria-label="Preview content"
        className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 focus-visible:-outline-offset-2"
      >
        <div className="mx-auto flex max-w-[66ch] flex-col gap-3.5">
          {answer.reasoning ? (
            // Open while the model is still thinking.
            <details key={String(text)} open={!text} className="text-[0.8125rem] text-on-surface-variant">
              <summary className="cursor-pointer font-medium">Reasoning</summary>
              <p className="pt-1.5 pl-3.5 break-words whitespace-pre-wrap">{answer.reasoning}</p>
            </details>
          ) : null}
          <p className="text-base leading-6.5 break-words whitespace-pre-wrap select-text">
            {answer.parts.map((part) =>
              "text" in part ? (
                part.sequence === selected ? (
                  <mark key={part.sequence} className="rounded-tag bg-primary-container text-on-primary-container">
                    {part.text}
                  </mark>
                ) : (
                  <span key={part.sequence}>{part.text}</span>
                )
              ) : (
                <span
                  key={`pause-${part.sequence}`}
                  className="mx-1.5 inline-flex items-center gap-1 rounded-[0.625rem] bg-status-4xx/20 px-2 align-[1px] text-xs leading-5"
                >
                  <Clock size={12} aria-hidden /> {duration(part.pauseMs)} pause
                </span>
              ),
            )}
            {live && text && !answer.ended ? (
              <span aria-hidden className="ml-0.5 inline-block h-4.5 w-2 rounded-xs bg-primary align-[-3px] motion-safe:animate-stream-caret" />
            ) : null}
          </p>
          {over && marked && !answer.ended && answer.lastMs !== null ? (
            <p className="text-sm font-medium text-status-4xx">Ended early: the stream closed before its end marker.</p>
          ) : null}
          {input !== null || output !== null ? (
            <p className="text-xs text-on-surface-variant">
              Tokens: {input ?? "–"} in · {output ?? "–"} out
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
