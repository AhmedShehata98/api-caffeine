import { useOpenEditor } from "./drafts";
import { Plus } from "lucide-react";
import { useState } from "react";

import type { Result } from "../../lib/ipc/result";
import { failureMessage } from "../../lib/query";
import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import type { Pipeline } from "./models";
import { usePipelines } from "./queries";

interface Props {
  add: (pipeline: Pipeline) => Promise<Result<Pipeline>>;
  onNew: () => void;
  onClose: (added: Pipeline | null) => void;
}

/** Which pipeline gets the request chosen in the sidebar. Port of `PipelineTargetDialog`. */
export function TargetDialog({ add, onNew, onClose }: Props) {
  useOpenEditor();
  const pipelines = usePipelines();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choose = async (pipeline: Pipeline) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await add(pipeline);
    if (result.ok) {
      onClose(result.value);
      return;
    }
    setSaving(false);
    setError(result.failure.message);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose(null)}
      title="Add request to pipeline"
      width={488}
      actions={
        <>
          {error === null ? null : (
            <>
              <p role="alert" className="mr-auto self-center text-sm text-error">
                {error}
              </p>
              <button
                type="button"
                className={textButtonClass}
                disabled={saving}
                onClick={() => {
                  setError(null);
                  void pipelines.refetch();
                }}
              >
                Refresh pipelines
              </button>
            </>
          )}
          <button type="button" className={textButtonClass} disabled={saving} onClick={() => onClose(null)}>
            Cancel
          </button>
          <button type="button" className={filledButtonClass} disabled={saving} onClick={onNew}>
            New pipeline
          </button>
        </>
      }
    >
      <div className="h-[280px] overflow-y-auto">
        {pipelines.isPending ? (
          <p className="text-sm">Loading pipelines…</p>
        ) : pipelines.isError ? (
          <p className="text-sm">
            {failureMessage(pipelines.error)}{" "}
            <button type="button" className="text-primary" onClick={() => void pipelines.refetch()}>
              Retry
            </button>
          </p>
        ) : pipelines.data.length === 0 ? (
          <p className="text-sm">No pipelines yet. Create one to add this request.</p>
        ) : (
          <ul>
            {pipelines.data.map((pipeline) => (
              <li key={pipeline.id}>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void choose(pipeline)}
                  className="flex w-full items-center gap-3 rounded-card px-3 py-2 text-left text-sm hover:bg-surface-high"
                >
                  <span className="min-w-0 flex-1 truncate">{pipeline.name}</span>
                  <Plus size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
