import { create } from "zustand";

export interface NameRequest {
  kind: "name";
  title: string;
  confirmLabel: string;
  label: string;
  initialValue: string;
  resolve: (value: string | null) => void;
}

export interface ConfirmRequest {
  kind: "confirm";
  title: string;
  message: string;
  confirmLabel: string;
  destructive: boolean;
  resolve: (value: boolean) => void;
}

export interface ConflictRequest {
  kind: "conflict";
  itemLabel: string;
  resolve: (value: ConflictChoice | null) => void;
}

type Request = (NameRequest | ConfirmRequest | ConflictRequest) & { id: number };
type NewRequest = NameRequest | ConfirmRequest | ConflictRequest;

export type ConflictChoice = "reload" | "overwrite";

export const useDialogs = create<{ queue: Request[] }>(() => ({ queue: [] }));

let nextId = 1;
const push = (request: NewRequest) =>
  useDialogs.setState((s) => ({ queue: [...s.queue, { ...request, id: nextId++ }] }));
/** By id: an answered dialog stays on screen for a moment, and answering it twice must not drop the next one. */
export const removeDialog = (id: number) => useDialogs.setState((s) => ({ queue: s.queue.filter((r) => r.id !== id) }));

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
