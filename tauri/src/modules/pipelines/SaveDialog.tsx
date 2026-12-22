import { useState, type ReactNode } from "react";

import type { Result } from "../../lib/ipc/result";
import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { useOpenEditor } from "./drafts";

export const fieldClass =
  "mt-1 w-full rounded-card border border-outline bg-surface px-3 py-2 text-on-surface outline-none focus:border-primary disabled:opacity-60";

interface Props {
  title: string;
  confirmLabel: string;
  width: number;
  save: () => Promise<Result<unknown>>;
  onClose: () => void;
  children: (saving: boolean) => ReactNode;
}

/** An editor dialog that stays open, with the message, when saving is refused. */
export function SaveDialog({ title, confirmLabel, width, save, onClose, children }: Props) {
  useOpenEditor();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await save();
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
      width={width}
      actions={
        <>
          <button type="button" className={textButtonClass} disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={filledButtonClass} disabled={saving} onClick={() => void submit()}>
            {saving ? "Saving" : confirmLabel}
          </button>
        </>
      }
    >
      <div className="max-h-[60vh] space-y-3 overflow-y-auto text-sm">
        {children(saving)}
        {error === null ? null : (
          <p role="alert" className="text-error">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
