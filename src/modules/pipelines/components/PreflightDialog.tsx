import { CircleAlert, CircleCheck, ChevronRight } from "lucide-react";

import type { Issue } from "../../../lib/ipc/pipelines";
import { Dialog, textButtonClass } from "../../../components/dialog/Dialog";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import type { StepSummary } from "../services/models";
import type { Preflight } from "../hooks/usePreflight";

interface Props {
  preflight: Preflight;
  steps: StepSummary[];
  onSelect: (issue: Issue & { stepId: string }) => void;
  onClose: () => void;
}

/** Every reason the pipeline cannot run now. Port of `PipelinePreflightDialog`. */
export function PreflightDialog({ preflight, steps, onSelect, onClose }: Props) {
  const names = new Map(steps.map((s) => [s.id, s.name]));
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Pipeline check"
      width={548}
      actions={
        <button type="button" className={textButtonClass} onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="h-[300px] overflow-y-auto text-sm">
        {preflight.state === "loading" ? (
          <LoadingView label="Checking pipeline…" />
        ) : preflight.state === "error" ? (
          <ErrorView message={preflight.message} onRetry={preflight.retry} />
        ) : preflight.issues.length === 0 ? (
          <EmptyView icon={CircleCheck} message="No issues found. The pipeline is checked again before running." />
        ) : (
          <ul>
            {preflight.issues.map((issue, index) => {
              const name = issue.stepId === null ? undefined : names.get(issue.stepId);
              const content = (
                <>
                  <CircleAlert size={18} aria-hidden className="shrink-0 text-error" />
                  <span className="min-w-0 flex-1">
                    <span className="block">{issue.message}</span>
                    {name === undefined ? null : (
                      <span className="block truncate text-xs text-on-surface-variant">{name}</span>
                    )}
                  </span>
                </>
              );
              const stepId = issue.stepId;
              return (
                // Messages can repeat across steps, so the position is part of the key.
                // oxlint-disable-next-line react/no-array-index-key
                <li key={`${index} ${issue.message}`}>
                  {name === undefined || stepId === null ? (
                    <div className="flex items-center gap-3 p-2">{content}</div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelect({ ...issue, stepId })}
                      className="state-layer flex w-full items-center gap-3 rounded-card p-2 text-left focus-visible:-outline-offset-2"
                    >
                      {content}
                      <ChevronRight size={18} aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
