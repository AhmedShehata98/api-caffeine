import { Copy } from "lucide-react";
import { useState } from "react";

import type { Preview } from "../../../lib/ipc/bindings/pipeline";
import type { ResponseField } from "../../../lib/ipc/pipelines";
import { Dialog, textButtonClass } from "../../../components/dialog/Dialog";
import { smallTextButtonClass } from "../../../components/buttons";
import { IconButton } from "../../../components/IconButton";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { FieldBrowser } from "./FieldBrowser";
import { responseExpression } from "../services/variables";
import { useSampleFields } from "../hooks/useSampleFields";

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
  const showBrowser = useDialogValue(browsing);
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
      <div className="space-y-3 text-sm">
        <p role="status">{feedback ?? "Copy an expression to use it in a later step."}</p>
        {outputs.map(([field, label]) => {
          const expression = responseExpression(stepId, field, field === "body" ? path : "");
          return (
            <div key={field} className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-title-s">{label}</p>
                <p className="font-mono text-xs break-all select-text">{expression}</p>
              </div>
              <IconButton
                icon={Copy}
                label={`Copy ${label} expression`}
                size="dense"
                onClick={() => void copy(expression, label)}
              />
            </div>
          );
        })}
        <p>
          {samples.length === 0 ? "No complete JSON sample is available for this step." : "Latest run sample · values masked."}
        </p>
        {fields.length + samples.length === 0 ? null : (
          <div className="-ml-3 flex gap-1">
            <button type="button" className={smallTextButtonClass} onClick={() => setBrowsing(true)}>
              Browse response fields
            </button>
            {path === "" ? null : (
              <button type="button" className={smallTextButtonClass} onClick={() => pick("")}>
                Use entire body
              </button>
            )}
          </div>
        )}
      </div>
      {showBrowser ? (
        <FieldBrowser samples={samples} schema={fields} selectedPath={path} onPick={pick} onClose={() => setBrowsing(false)} />
      ) : null}
    </Dialog>
  );
}
