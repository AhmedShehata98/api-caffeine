import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog, filledButtonClass, outlinedButtonClass, textButtonClass } from "./Dialog";
import { TextField } from "./TextField";

interface NameRequest {
  kind: "name";
  title: string;
  confirmLabel: string;
  label: string;
  initialValue: string;
  resolve: (value: string | null) => void;
}

interface ConfirmRequest {
  kind: "confirm";
  title: string;
  message: string;
  confirmLabel: string;
  destructive: boolean;
  resolve: (value: boolean) => void;
}

interface ConflictRequest {
  kind: "conflict";
  itemLabel: string;
  resolve: (value: ConflictChoice | null) => void;
}

type Request = NameRequest | ConfirmRequest | ConflictRequest;

export type ConflictChoice = "reload" | "overwrite";

const useDialogs = create<{ queue: Request[] }>(() => ({ queue: [] }));

const push = (request: Request) => useDialogs.setState((s) => ({ queue: [...s.queue, request] }));
const pop = () => useDialogs.setState((s) => ({ queue: s.queue.slice(1) }));

/** Asks for a name. Resolves to the text as typed (callers validate it), or null when cancelled. */
export function askName(options: {
  title: string;
  confirmLabel: string;
  label?: string;
  initialValue?: string;
}): Promise<string | null> {
  return new Promise((resolve) =>
    push({ kind: "name", label: "Name", initialValue: "", ...options, resolve }),
  );
}

/** Resolves to true only when the user confirms. */
export function askConfirm(options: {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => push({ kind: "confirm", destructive: false, ...options, resolve }));
}

/** Someone else saved first: load their version, or save ours on top. Null when cancelled. */
export function askConflict(itemLabel: string): Promise<ConflictChoice | null> {
  return new Promise((resolve) => push({ kind: "conflict", itemLabel, resolve }));
}

function ConflictDialog({ request }: { request: ConflictRequest }) {
  const finish = (result: ConflictChoice | null) => {
    request.resolve(result);
    pop();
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

function NameDialog({ request }: { request: NameRequest }) {
  const [value, setValue] = useState(request.initialValue);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  const finish = (result: string | null) => {
    request.resolve(result);
    pop();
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
  const request = useDialogs((s) => s.queue[0]);
  if (!request) return null;
  if (request.kind === "conflict") return <ConflictDialog key={request.itemLabel} request={request} />;
  if (request.kind === "name") return <NameDialog key={request.title + request.initialValue} request={request} />;
  const finish = (result: boolean) => {
    request.resolve(result);
    pop();
  };
  return (
    <ConfirmDialog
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
