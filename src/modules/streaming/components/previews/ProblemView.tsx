import { Unplug } from "lucide-react";

import { filledButtonClass } from "../../../../components/buttons";
import type { StreamProblem } from "../../../../lib/ipc/stream";
import { actionLabels, problemText, type ProblemAction } from "../../services/problemText";
import { shapePolygon } from "../../services/shapes";

/** Why it did not connect or why it stopped, one thing to do, and what the server said. */
export function ProblemView({ problem, onAction }: { problem: StreamProblem; onAction: (action: ProblemAction) => void }) {
  const { title, action } = problemText(problem);
  const { reply } = problem;
  return (
    <div role="alert" className="h-full overflow-y-auto px-7 py-9 [@media(max-height:719px)]:py-5">
      <div className="mx-auto flex max-w-155 flex-col items-start gap-4">
        <span
          aria-hidden
          className="grid size-18 shrink-0 place-items-center bg-status-5xx/15 text-status-5xx"
          style={{ clipPath: shapePolygon("flower") }}
        >
          <Unplug size={30} />
        </span>
        <h2 className="font-headline text-[2rem] leading-10 font-medium text-balance">{title}</h2>
        <p className="text-base break-words text-on-surface-variant">{problem.message}</p>
        <button type="button" className={filledButtonClass} onClick={() => onAction(action)}>
          {actionLabels[action]}
        </button>
        {reply ? (
          <div className="mt-2 flex w-full flex-col items-start gap-2 text-xs">
            <span className="rounded-tag bg-status-5xx/15 px-2 py-1 font-semibold">HTTP {reply.status}</span>
            <pre
              tabIndex={0}
              aria-label="What the server sent"
              className="max-h-60 w-full overflow-auto rounded-2xl bg-stream-well p-4 font-mono whitespace-pre-wrap"
            >
              {[...reply.headers.map((h) => `${h.name}: ${h.values.join(", ")}`), ...(reply.headers.length > 0 ? [""] : []), reply.body].join("\n")}
            </pre>
          </div>
        ) : null}
      </div>
    </div>
  );
}
