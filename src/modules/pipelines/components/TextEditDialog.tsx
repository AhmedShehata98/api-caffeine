import { useOpenEditor } from "../hooks/useOpenEditor";
import { useState } from "react";

import type { Result } from "../../../lib/ipc/result";
import { Dialog, filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { TextField } from "../../../components/TextField";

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
        <TextField
          label={label}
          error={error}
          autoFocus
          onFocus={(event) => event.target.select()}
          value={text}
          disabled={saving}
          onChange={(event) => setText(event.target.value)}
        />
      </form>
    </Dialog>
  );
}
