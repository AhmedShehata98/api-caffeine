import { useState } from "react";

import { Dialog, filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { discardDraft, flushDraft, hasPendingDrafts, useDrafts } from "../store/drafts";
import { answerLeave, useLeavePrompt } from "../store/leavePrompt";

function Prompt() {
  const drafts = Object.entries(useDrafts((state) => state.drafts));
  const [busy, setBusy] = useState(false);
  const saving = busy || drafts.some(([, draft]) => draft.saving);
  const none = drafts.length === 0;

  const save = async () => {
    setBusy(true);
    const results = await Promise.all(drafts.map(([id]) => flushDraft(id)));
    if (results.every((result) => result.ok) && !hasPendingDrafts()) answerLeave(true);
    else setBusy(false);
  };
  const discard = () => {
    for (const [id] of drafts) discardDraft(id);
    answerLeave(true);
  };
  const confirmLabel = saving
    ? "Saving…"
    : none
      ? "Continue"
      : drafts.some(([, draft]) => draft.failure !== null)
        ? "Retry save"
        : "Save changes";

  return (
    <Dialog
      open
      // Escape and outside clicks mean "Stay".
      onOpenChange={(open) => !open && answerLeave(false)}
      title="Unsaved pipeline changes"
      width={468}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={() => answerLeave(false)}>
            Stay
          </button>
          {none ? null : (
            <button type="button" className={textButtonClass} disabled={saving} onClick={discard}>
              Discard changes
            </button>
          )}
          <button
            type="button"
            className={filledButtonClass}
            disabled={saving}
            onClick={() => (none ? answerLeave(true) : void save())}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm">
        {none ? "All changes have been saved." : "Leaving without saving will discard these local changes."}
      </p>
      <ul className="mt-3 space-y-2">
        {drafts.map(([id, draft]) => (
          <li key={id} className="text-sm">
            <p className="truncate">{draft.base.name}</p>
            <p role="status" className="text-xs text-on-surface-variant">
              {draft.saving ? "Saving…" : (draft.failure ?? "Unsaved changes")}
            </p>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function LeaveDialogHost() {
  const asking = useLeavePrompt((state) => state.resolve !== null);
  return useDialogValue(asking) ? <Prompt /> : null;
}
