import { useCallback, useEffect, useReducer, useRef } from "react";

import { listMcpResources, type McpResourceEntry } from "../../../lib/ipc/mcp";

const pageLimit = 1000;
const itemLimit = 10_000;

export interface ResourceList {
  items: McpResourceEntry[];
  loading: boolean;
  nextCursor: string | null;
  failure: string | null;
  /** True once a page was asked for; the first page is loaded on its own. */
  started: boolean;
}

const initial: ResourceList = { items: [], loading: false, nextCursor: null, failure: null, started: false };

type Action = { type: "reset" } | { type: "set"; state: ResourceList };

const reducer = (_state: ResourceList, action: Action): ResourceList =>
  action.type === "reset" ? initial : action.state;

/**
 * Resources, or templates, with explicit paging and retry. Port of `McpResourcesNotifier`.
 * Only the first page is loaded on its own. `available` false: the server lists none.
 */
export function useResourceList(serverId: string, templates: boolean, available: boolean) {
  const [state, dispatch] = useReducer(reducer, initial);
  /** Only `set` and `refresh` write this, so a repeated effect run sees the latest state. */
  const latest = useRef(initial);
  const generation = useRef(0);
  const pages = useRef(0);
  const cursors = useRef(new Set<string>());

  const loadNext = useCallback(async () => {
    const before = latest.current;
    if (!available || before.loading || (pages.current > 0 && before.nextCursor === null)) return;
    const mine = generation.current;
    const set = (next: ResourceList) => {
      latest.current = next;
      dispatch({ type: "set", state: next });
    };
    set({ ...before, loading: true, started: true, failure: null });
    const result = await listMcpResources(serverId, templates, before.nextCursor);
    if (mine !== generation.current) return;
    if (!result.ok) {
      set({
        items: before.items,
        loading: false,
        started: true,
        nextCursor: before.nextCursor,
        failure: result.failure.message,
      });
      return;
    }
    const { items, nextCursor } = result.value;
    if (
      pages.current >= pageLimit ||
      before.items.length + items.length > itemLimit ||
      (nextCursor !== null && cursors.current.has(nextCursor))
    ) {
      set({
        items: before.items,
        loading: false,
        started: true,
        nextCursor: null,
        failure: "The resource list exceeded its pagination limit or repeated a cursor. Refresh to start again.",
      });
      return;
    }
    if (nextCursor !== null) cursors.current.add(nextCursor);
    pages.current += 1;
    set({ items: [...before.items, ...items], loading: false, started: true, nextCursor, failure: null });
  }, [serverId, templates, available]);

  const refresh = useCallback(() => {
    generation.current += 1;
    pages.current = 0;
    cursors.current.clear();
    latest.current = initial;
    dispatch({ type: "reset" });
    void loadNext();
  }, [loadNext]);

  useEffect(() => {
    void loadNext();
  }, [loadNext]);

  return { list: state, loadNext, refresh };
}
