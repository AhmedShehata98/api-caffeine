import { useOpenEditor } from "./drafts";
import { useState } from "react";

import type { Result } from "../../lib/ipc/result";
import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";

interface Props {
  title: string;
  label: string;
  confirmLabel: string;
  initialValue: string;
  save: (text: string) => Promise<Result<unknown>>;
  onClose: () => void;
}

/** Stays open with the message when saving fails. Port of `PipelineTextEditDialog`. */
export function TextEditDialog({ title, label, confirmLabel, initialValue, save, onClose }: Props) {
  useOpenEditor();
  const [text, setText] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await save(text);
    if (result.ok) {
      onClose();
      return;
    }
    setSaving(false);
    setError(result.failure.message);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose()}
      title={title}
      width={408}
      actions={
        <>
          <button type="button" className={textButtonClass} disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="pipeline-text" className={filledButtonClass} disabled={saving}>
            {saving ? "Saving" : confirmLabel}
          </button>
        </>
      }
    >
      <form
        id="pipeline-text"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className="block text-sm">
          <span className="text-on-surface-variant">{label}</span>
          <input
            autoFocus
            onFocus={(event) => event.target.select()}
            value={text}
            disabled={saving}
            onChange={(event) => setText(event.target.value)}
            className="mt-1 h-10 w-full rounded-card border border-outline bg-surface px-3 text-on-surface outline-none focus:border-primary"
          />
        </label>
        {error === null ? null : (
          <p role="alert" className="mt-2 text-sm text-error">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
