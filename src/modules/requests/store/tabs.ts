import { create } from "zustand";

import { cancelRequest } from "../../../lib/ipc/requests";
import { paramsFromUrl } from "../services/urlParamsSync";
import {
  emptyDraft,
  emptyGraphqlDraft,
  isDirty,
  type HttpRequestDraft,
  type RequestTab,
  type SavedRequest,
  type SendState,
} from "../services/models";
import { untitledRequestName } from "../constants/names";

export interface RequestTabsState {
  tabs: RequestTab[];
  activeId: string | null;
}

/** Tabs that have a request on its way, so closing them can stop it. */
const inFlight = new Set<string>();

export const markInFlight = (tabId: string) => void inFlight.add(tabId);

export const clearInFlight = (tabId: string) => void inFlight.delete(tabId);

export const isInFlight = (tabId: string) => inFlight.has(tabId);

let counter = 0;

const nextTabId = () => `tab-${(counter += 1)}`;

const withParamsFromUrl = (draft: HttpRequestDraft): HttpRequestDraft => ({
  ...draft,
  params: paramsFromUrl(draft.url, draft.params),
});

const blankTab = (id: string, name: string, draft: HttpRequestDraft, collectionId: string | null): RequestTab => ({
  id,
  name,
  draft,
  savedDraft: null,
  savedRequestId: null,
  savedVersion: 1,
  collectionId,
  sendState: { kind: "idle" },
});

interface TabsActions {
  openNew: (collectionId?: string, kind?: "http" | "graphql") => string;
  openDraft: (draft: HttpRequestDraft, name?: string) => string;
  openSaved: (request: SavedRequest) => void;
  activate: (id: string) => void;
  close: (id: string) => void;
  closeAll: () => void;
  closeWhere: (test: (tab: RequestTab) => boolean) => void;
  closeDeletedRequest: (requestId: string) => void;
  editActive: (edit: (draft: HttpRequestDraft) => HttpRequestDraft) => void;
  setSendState: (id: string, state: SendState) => void;
  resetToSaved: (id: string, saved: SavedRequest) => void;
  markSaved: (id: string, saved: SavedRequest) => void;
  /** Keeps tabs in step with the stored requests: renames follow, deleted ones detach. */
  reconcile: (saved: SavedRequest[]) => void;
}

const savedFields = (saved: SavedRequest) => ({
  name: saved.name,
  savedRequestId: saved.id,
  savedDraft: saved.draft,
  savedVersion: saved.version,
  collectionId: saved.collectionId,
});

/** Port of `RequestTabsNotifier`. */
export const useRequestTabs = create<RequestTabsState & TabsActions>((set, get) => {
  const update = (id: string, change: (tab: RequestTab) => RequestTab) =>
    set((s) => ({ tabs: s.tabs.map((t) => (t.id === id ? change(t) : t)) }));

  const closeWhere = (test: (tab: RequestTab) => boolean) => {
    const { tabs, activeId } = get();
    const closing = new Set(tabs.filter(test).map((t) => t.id));
    if (closing.size === 0) return;
    for (const id of closing) {
      if (inFlight.delete(id)) void cancelRequest(id);
    }
    const remaining = tabs.filter((t) => !closing.has(t.id));
    let nextActive = activeId;
    if (activeId !== null && closing.has(activeId)) {
      // The nearest tab to the left that stays, else the first that stays.
      const before = tabs.slice(0, tabs.findIndex((t) => t.id === activeId)).filter((t) => !closing.has(t.id));
      nextActive = before.at(-1)?.id ?? remaining[0]?.id ?? null;
    }
    set({ tabs: remaining, activeId: nextActive });
  };

  return {
    tabs: [],
    activeId: null,

    openNew: (collectionId, kind = "http") => {
      const id = nextTabId();
      const draft = kind === "graphql" ? emptyGraphqlDraft() : emptyDraft();
      set((s) => ({
        tabs: [...s.tabs, blankTab(id, untitledRequestName, draft, collectionId ?? null)],
        activeId: id,
      }));
      return id;
    },

    openDraft: (draft, name) => {
      const id = nextTabId();
      set((s) => ({
        tabs: [...s.tabs, blankTab(id, name ?? untitledRequestName, withParamsFromUrl(draft), null)],
        activeId: id,
      }));
      return id;
    },

    openSaved: (request) => {
      const open = get().tabs.find((t) => t.savedRequestId === request.id);
      if (open) {
        set({ activeId: open.id });
        return;
      }
      const id = nextTabId();
      const tab: RequestTab = { ...blankTab(id, request.name, request.draft, request.collectionId), ...savedFields(request) };
      set((s) => ({ tabs: [...s.tabs, tab], activeId: id }));
    },

    activate: (id) => {
      if (get().tabs.some((t) => t.id === id)) set({ activeId: id });
    },

    close: (id) => closeWhere((t) => t.id === id),
    closeAll: () => closeWhere(() => true),
    closeWhere,
    closeDeletedRequest: (requestId) => closeWhere((t) => t.savedRequestId === requestId),

    editActive: (edit) => {
      const id = get().activeId;
      if (id !== null) update(id, (t) => ({ ...t, draft: edit(t.draft) }));
    },

    setSendState: (id, sendState) => update(id, (t) => ({ ...t, sendState })),

    resetToSaved: (id, saved) => update(id, (t) => ({ ...t, ...savedFields(saved), draft: saved.draft })),

    markSaved: (id, saved) => update(id, (t) => ({ ...t, ...savedFields(saved) })),

    reconcile: (saved) => {
      const byId = new Map(saved.map((s) => [s.id, s]));
      let changed = false;
      const tabs = get().tabs.map((tab) => {
        if (tab.savedRequestId === null) return tab;
        const current = byId.get(tab.savedRequestId);
        if (current) {
          if (tab.name === current.name && tab.collectionId === current.collectionId) return tab;
          changed = true;
          return { ...tab, name: current.name, collectionId: current.collectionId };
        }
        changed = true;
        return { ...tab, savedRequestId: null, savedDraft: null };
      });
      if (changed) set({ tabs });
    },
  };
});

export const activeTab = (s: RequestTabsState): RequestTab | null => s.tabs.find((t) => t.id === s.activeId) ?? null;

export const unsavedTabCount = (): number => useRequestTabs.getState().tabs.filter(isDirty).length;
