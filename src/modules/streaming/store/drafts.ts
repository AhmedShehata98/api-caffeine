import { create } from "zustand";

import { isPractice } from "../constants/practice";
import {
  connectionDraftsEqual,
  emptyConnectionDraft,
  secretFields,
  type ConnectionDraft,
  type StreamConnection,
  type StreamProtocol,
} from "../services/models";

/** A connection opened in this window, with its unsaved edits. */
export interface OpenConnection {
  id: string;
  projectId: string;
  protocol: StreamProtocol;
  /** `null` until saved. */
  saved: StreamConnection | null;
  /** The draft as saved, with this device's secret values filled in. */
  baseline: ConnectionDraft;
  draft: ConnectionDraft;
  /** Listed secret fields with no value on this device. */
  missing: string[];
}

/** An untouched practice connection holds nothing of the user's, so there is nothing to lose. */
export const isUnsaved = ({ saved, baseline, draft }: OpenConnection): boolean =>
  !connectionDraftsEqual(
    draft,
    // The checks a new connection starts with are not the user's own work.
    // Choosing a provider is how a chat starts, not work to lose.
    saved || isPractice(baseline.request.url) || baseline.llm ? baseline : { ...emptyConnectionDraft(draft.name), checks: baseline.checks },
  );

interface DraftsState {
  open: Record<string, OpenConnection>;
  start: (connection: OpenConnection) => void;
  edit: (id: string, change: (draft: ConnectionDraft) => ConnectionDraft) => void;
  /** `sent` is the draft that was saved; edits made since stay unsaved. */
  saved: (id: string, connection: StreamConnection, sent: ConnectionDraft) => void;
  discard: (id: string) => void;
}

export const useStreamDrafts = create<DraftsState>((set) => ({
  open: {},
  start: (connection) => set((s) => ({ open: { ...s.open, [connection.id]: connection } })),
  edit: (id, change) =>
    set((s) => {
      const current = s.open[id];
      return current ? { open: { ...s.open, [id]: { ...current, draft: change(current.draft) } } } : s;
    }),
  saved: (id, connection, sent) =>
    set((s) => {
      const current = s.open[id];
      if (!current) return s;
      const { name, secretKeys, request } = connection.draft;
      const baseline = { ...sent, name, secretKeys, request: { ...sent.request, url: request.url } };
      const values = new Map(secretFields(baseline).map((f) => [f.key, f.value]));
      const next: OpenConnection = {
        ...current,
        saved: connection,
        baseline,
        draft: current.draft === sent ? baseline : current.draft,
        missing: secretKeys.filter((key) => values.get(key) === ""),
      };
      return { open: { ...s.open, [id]: next } };
    }),
  discard: (id) =>
    set((s) => {
      const open = { ...s.open };
      delete open[id];
      return { open };
    }),
}));

export const unsavedStreamCount = (): number => Object.values(useStreamDrafts.getState().open).filter(isUnsaved).length;

export const discardStreamDrafts = (): void => useStreamDrafts.setState({ open: {} });
