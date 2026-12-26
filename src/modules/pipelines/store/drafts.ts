import { useEffect } from "react";
import { create } from "zustand";

import { fail, ok, type Result } from "../../../lib/ipc/result";
import { getPipelineService } from "../services/instance";
import type { Pipeline } from "../services/models";
import { forgetResults } from "./runs";
import { putPipeline, refreshPipelines } from "../services/cache";

/**
 * An edit that is not saved yet. Editing is locked while one exists, so there is
 * never a second change on top of it. Port of `PipelineDraftController` and its registry.
 */
export interface Draft {
  /** The saved pipeline the edit started from. */
  base: Pipeline;
  definition: unknown;
  saving: boolean;
  failure: string | null;
}

interface Drafts {
  /** By pipeline ID. */
  drafts: Record<string, Draft>;
  /** Open editor dialogs, which hold text of their own. */
  openEditors: number;
}

export const useDrafts = create<Drafts>(() => ({ drafts: {}, openEditors: 0 }));

const delayMs = 400;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlight = new Map<string, Promise<Result<void>>>();

const draftOf = (id: string): Draft | undefined => useDrafts.getState().drafts[id];
const put = (id: string, draft: Draft | null) =>
  useDrafts.setState((state) => {
    const drafts = { ...state.drafts };
    if (draft) drafts[id] = draft;
    else delete drafts[id];
    return { drafts };
  });

export const hasPendingDrafts = (): boolean => Object.keys(useDrafts.getState().drafts).length > 0;

/** The pipeline as the screen should show it. */
export const visiblePipeline = (saved: Pipeline, draft: Draft | undefined): Pipeline =>
  draft ? { ...draft.base, definition: draft.definition } : saved;

/** Shows the change at once and saves it shortly after. */
export function queueEdit(base: Pipeline, definition: unknown): void {
  forgetResults(base.id);
  put(base.id, { base, definition, saving: false, failure: null });
  clearTimeout(timers.get(base.id));
  timers.set(
    base.id,
    setTimeout(() => void flushDraft(base.id), delayMs),
  );
}

export function flushDraft(id: string): Promise<Result<void>> {
  clearTimeout(timers.get(id));
  const running = inFlight.get(id);
  if (running) return running;
  const draft = draftOf(id);
  if (!draft) return Promise.resolve(ok(undefined));
  const save = async (): Promise<Result<void>> => {
    put(id, { ...draft, saving: true, failure: null });
    const result = await getPipelineService().save(draft.base, draft.definition);
    inFlight.delete(id);
    if (!result.ok) {
      if (draftOf(id)) put(id, { ...draft, saving: false, failure: result.failure.message });
      return fail(result.failure);
    }
    putPipeline(result.value);
    put(id, null);
    return ok(undefined);
  };
  const promise = save();
  inFlight.set(id, promise);
  return promise;
}

/** Drops local edits only. A save in flight must finish first. */
export function discardDraft(id: string): void {
  const draft = draftOf(id);
  if (!draft || draft.saving) return;
  clearTimeout(timers.get(id));
  put(id, null);
  refreshPipelines(draft.base.projectId);
}

/** Forgets every draft, when the account changes. */
export function clearDrafts(): void {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
  useDrafts.setState({ drafts: {} });
}

/** Counts an editor dialog as open while it is mounted. */
export function useOpenEditor(): void {
  useEffect(() => {
    useDrafts.setState((state) => ({ openEditors: state.openEditors + 1 }));
    return () => useDrafts.setState((state) => ({ openEditors: state.openEditors - 1 }));
  }, []);
}
