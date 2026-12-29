import { foldAnswer } from "../../services/answer";
import type { StreamRow } from "../../../../lib/ipc/stream";

interface Props {
  rows: StreamRow[];
  selected: number | null;
  /** The stream is over, so no more is coming. */
  over: boolean;
  /** The format has an end marker, so its absence means something. */
  marked: boolean;
}

const duration = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`);

function Number({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="order-2 truncate text-xs text-on-surface-variant">{label}</dt>
      <dd className="truncate font-headline text-headline-s tabular-nums">{value}</dd>
    </div>
  );
}

/** The chunks joined into an answer. Text only: nothing in it is loaded or run. */
export function AnswerPreview({ rows, selected, over, marked }: Props) {
  const answer = foldAnswer(rows);
  const text = answer.parts.some((part) => "text" in part);
  const { input, output } = answer.usage;
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-3 gap-3">
        <Number label="To first text" value={duration(answer.firstTextMs)} />
        <Number label="Chunks a second" value={answer.chunksPerSecond === null ? "–" : answer.chunksPerSecond.toFixed(0)} />
        <Number label="Total" value={duration(answer.lastMs)} />
      </dl>
      {answer.reasoning ? (
        // Open while the model is still thinking.
        <details key={String(text)} open={!text} className="rounded-card bg-surface-container px-3 py-2 text-sm">
          <summary className="cursor-pointer text-on-surface-variant">Reasoning</summary>
          <p className="mt-1 break-words whitespace-pre-wrap">{answer.reasoning}</p>
        </details>
      ) : null}
      <p className="text-sm break-words whitespace-pre-wrap">
        {answer.parts.map((part) =>
          "text" in part ? (
            part.sequence === selected ? (
              <mark key={part.sequence} className="rounded-tag bg-secondary-container text-on-secondary-container">
                {part.text}
              </mark>
            ) : (
              <span key={part.sequence}>{part.text}</span>
            )
          ) : (
            <span key={`pause-${part.sequence}`} className="mx-1 rounded-tag bg-surface-container px-1 text-xs text-on-surface-variant">
              {duration(part.pauseMs)} pause
            </span>
          ),
        )}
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
  );
}
