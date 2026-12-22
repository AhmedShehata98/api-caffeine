import { Copy } from "lucide-react";
import { useState } from "react";

import type { Preview } from "../../lib/ipc/bindings/pipeline";
import type { ResponseField } from "../../lib/ipc/pipelines";
import { Dialog, textButtonClass } from "../../lib/ui/Dialog";
import { FieldBrowser } from "./FieldBrowser";
import { responseExpression, useSampleFields } from "./variables";

const outputs = [
  ["status", "HTTP status"],
  ["headers", "Response headers"],
  ["text", "Response text"],
  ["body", "JSON body"],
] as const;

interface Props {
  stepId: string;
  fields: ResponseField[];
  preview: Preview | null | undefined;
  onClose: () => void;
}

/** The expressions that read this step's response. Port of `PipelineOutputsDialog`. */
export function OutputsDialog({ stepId, fields, preview, onClose }: Props) {
  const samples = useSampleFields(preview);
  const [path, setPath] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const pick = (next: string) => {
    setPath(next);
    setFeedback(null);
    setBrowsing(false);
  };
  const copy = async (expression: string, label: string) => {
    try {
      await navigator.clipboard.writeText(expression);
      setFeedback(`${label} expression copied.`);
    } catch {
      setFeedback("Could not copy. Select the expression and press Ctrl+C.");
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Step outputs"
      width={508}
      actions={
        <button type="button" className={textButtonClass} onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="max-h-[55vh] space-y-3 overflow-y-auto text-sm">
        <p role="status">{feedback ?? "Copy an expression to use it in a later step."}</p>
        {outputs.map(([field, label]) => {
          const expression = responseExpression(stepId, field, field === "body" ? path : "");
          return (
            <div key={field} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{label}</p>
                <p className="font-mono text-xs break-all select-text">{expression}</p>
              </div>
              <button
                type="button"
                aria-label={`Copy ${label} expression`}
                onClick={() => void copy(expression, label)}
                className="rounded-full p-2 hover:bg-surface-highest"
              >
                <Copy size={16} aria-hidden />
              </button>
            </div>
          );
        })}
        <p>
          {samples.length === 0 ? "No complete JSON sample is available for this step." : "Latest run sample · values masked."}
        </p>
        {fields.length + samples.length === 0 ? null : (
          <div className="flex gap-3 text-primary">
            <button type="button" onClick={() => setBrowsing(true)}>
              Browse response fields
            </button>
            {path === "" ? null : (
              <button type="button" onClick={() => pick("")}>
                Use entire body
              </button>
            )}
          </div>
        )}
      </div>
      {browsing ? (
        <FieldBrowser samples={samples} schema={fields} selectedPath={path} onPick={pick} onClose={() => setBrowsing(false)} />
      ) : null}
    </Dialog>
  );
}
