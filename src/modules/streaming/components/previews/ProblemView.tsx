import { TriangleAlert } from "lucide-react";

import { filledButtonClass } from "../../../../components/buttons";
import type { StreamProblem } from "../../../../lib/ipc/stream";
import { actionLabels, problemText, type ProblemAction } from "../../services/problemText";

/** Why it did not connect or why it stopped, what the server said, and one thing to do. */
export function ProblemView({ problem, onAction }: { problem: StreamProblem; onAction: (action: ProblemAction) => void }) {
  const { title, action } = problemText(problem);
  const { reply } = problem;
  return (
    <div role="alert" className="flex h-full flex-col items-center gap-3 overflow-y-auto p-6 text-center">
      <TriangleAlert size={32} aria-hidden className="mt-auto shrink-0 text-status-5xx" />
      <h2 className="font-headline text-title-l">{title}</h2>
      <p className="max-w-md text-sm break-words text-on-surface-variant">{problem.message}</p>
      <button type="button" className={filledButtonClass} onClick={() => onAction(action)}>
        {actionLabels[action]}
      </button>
      {reply ? (
        <details className="mb-auto w-full max-w-xl text-left text-xs">
          <summary className="cursor-pointer text-center">What the server sent</summary>
          <pre tabIndex={0} className="mt-2 max-h-48 overflow-auto rounded-card bg-surface-container p-3 font-mono whitespace-pre-wrap">
            {[`HTTP ${reply.status}`, ...reply.headers.map((h) => `${h.name}: ${h.values.join(", ")}`), "", reply.body].join("\n")}
          </pre>
        </details>
      ) : (
        <div className="mb-auto" />
      )}
    </div>
  );
}
