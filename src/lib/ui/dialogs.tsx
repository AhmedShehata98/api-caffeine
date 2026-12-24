import { useEffect, useRef, useState } from "react";
import { create } from "zustand";

import { ConfirmDialog } from "./ConfirmDialog";
import { Dialog, filledButtonClass, outlinedButtonClass, textButtonClass } from "./Dialog";
import { TextField } from "./TextField";
import { useDialogValue } from "./useDialogValue";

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

type Request = (NameRequest | ConfirmRequest | ConflictRequest) & { id: number };
type NewRequest = NameRequest | ConfirmRequest | ConflictRequest;

export type ConflictChoice = "reload" | "overwrite";

const useDialogs = create<{ queue: Request[] }>(() => ({ queue: [] }));

let nextId = 1;
const push = (request: NewRequest) =>
  useDialogs.setState((s) => ({ queue: [...s.queue, { ...request, id: nextId++ }] }));
/** By id: an answered dialog stays on screen for a moment, and answering it twice must not drop the next one. */
const remove = (id: number) => useDialogs.setState((s) => ({ queue: s.queue.filter((r) => r.id !== id) }));

/** Drops every open question. Tests use it, so a dialog left open cannot cover the next test. */
export const clearDialogs = () => useDialogs.setState({ queue: [] });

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

function ConflictDialog({ request }: { request: ConflictRequest & { id: number } }) {
  const finish = (result: ConflictChoice | null) => {
    request.resolve(result);
    remove(request.id);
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
    remove(request.id);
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
    remove(request.id);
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
