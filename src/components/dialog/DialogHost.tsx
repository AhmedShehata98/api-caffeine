import { useEffect, useRef, useState } from "react";

import { TextField } from "../TextField";
import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog, filledButtonClass, outlinedButtonClass, textButtonClass } from "./Dialog";
import { removeDialog, useDialogs, type ConflictChoice, type ConflictRequest, type NameRequest } from "./dialogs";
import { useDialogValue } from "./useDialogValue";

function ConflictDialog({ request }: { request: ConflictRequest & { id: number } }) {
  const finish = (result: ConflictChoice | null) => {
    request.resolve(result);
    removeDialog(request.id);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && finish(null)}
      title="Changed by someone else"
      width={420}
      description={`Someone saved a newer version of ${request.itemLabel} while you were editing. Load their version, or save yours on top of it.`}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={() => finish(null)}>
            Cancel
          </button>
          <button type="button" className={outlinedButtonClass} onClick={() => finish("reload")}>
            Load theirs
          </button>
          <button type="button" className={filledButtonClass} onClick={() => finish("overwrite")}>
            Overwrite
          </button>
        </>
      }
    />
  );
}

function NameDialog({ request }: { request: NameRequest & { id: number } }) {
  const [value, setValue] = useState(request.initialValue);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  const finish = (result: string | null) => {
    request.resolve(result);
    removeDialog(request.id);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && finish(null)}
      title={request.title}
      width={360}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={() => finish(null)}>
            Cancel
          </button>
          <button type="submit" form="name-dialog" className={filledButtonClass}>
            {request.confirmLabel}
          </button>
        </>
      }
    >
      <form
        id="name-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          finish(value);
        }}
      >
        <TextField
          ref={input}
          label={request.label}
          autoFocus
          autoComplete="off"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </form>
    </Dialog>
  );
}

/** Renders the dialog asked for by `askName` / `askConfirm`, one at a time. */
export function DialogHost() {
  const request = useDialogValue(useDialogs((s) => s.queue[0]));
  if (!request) return null;
  if (request.kind === "conflict") return <ConflictDialog key={request.id} request={request} />;
  if (request.kind === "name") return <NameDialog key={request.id} request={request} />;
  const finish = (result: boolean) => {
    request.resolve(result);
    removeDialog(request.id);
  };
  return (
    <ConfirmDialog
      key={request.id}
      open
      title={request.title}
      message={request.message}
      confirmLabel={request.confirmLabel}
      destructive={request.destructive}
      onConfirm={() => finish(true)}
      onCancel={() => finish(false)}
    />
  );
}
