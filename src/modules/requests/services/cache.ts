import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { queryClient, unwrap } from "../../../lib/query";
import { cachedCollections, useCollections } from "../../collections/collections";
import { useCurrentProject, type ProjectChange } from "../../project/project";
import { getSavedRequestService } from "./instance";
import { toSavedRequest, type SavedRequest } from "./models";
import { useRequestTabs } from "../store/tabs";

export const requestKeys = {
  list: (projectId: string) => ["requests", projectId] as const,
};

const none: SavedRequest[] = [];

/** The requests of every collection in the open project (empty while loading). */
export function useSavedRequests(): { data: SavedRequest[]; isLoading: boolean; error: unknown } {
  const query = useSavedRequestsQuery();
  return { data: query.data ?? none, isLoading: query.isLoading, error: query.error };
}

function useSavedRequestsQuery() {
  const projectId = useCurrentProject().data?.id;
  const collections = useCollections();
  // Only the ids matter: renaming a collection must not reload requests.
  const ids = (collections.data ?? []).map((c) => c.id).join(",");
  const query = useQuery<SavedRequest[]>({
    queryKey: requestKeys.list(projectId ?? ""),
    queryFn: () => (ids === "" ? Promise.resolve([]) : unwrap(getSavedRequestService().list(ids.split(",")))),
    enabled: projectId !== undefined && collections.data !== undefined,
  });
  const seen = useRef(ids);
  useEffect(() => {
    if (seen.current === ids) return;
    seen.current = ids;
    if (projectId !== undefined) void queryClient.invalidateQueries({ queryKey: requestKeys.list(projectId) });
  }, [ids, projectId]);
  return query;
}

export const cachedRequests = (projectId: string): SavedRequest[] =>
  queryClient.getQueryData<SavedRequest[]>(requestKeys.list(projectId)) ?? [];

export function setCachedRequests(projectId: string, list: SavedRequest[]): void {
  queryClient.setQueryData(requestKeys.list(projectId), list);
}

export function upsertCachedRequest(projectId: string, saved: SavedRequest): void {
  // Nothing loaded yet: the first load will include it.
  if (queryClient.getQueryData(requestKeys.list(projectId)) === undefined) return;
  const current = cachedRequests(projectId);
  setCachedRequests(
    projectId,
    current.some((r) => r.id === saved.id) ? current.map((r) => (r.id === saved.id ? saved : r)) : [...current, saved],
  );
}

/** Applies another person's change. Port of `SavedRequestsNotifier._apply`. */
export function applyRequestChange(projectId: string, change: ProjectChange): void {
  if (change.table !== "requests") return;
  if (change.type === "delete") {
    useRequestTabs.getState().closeDeletedRequest(change.id);
    const current = queryClient.getQueryData<SavedRequest[]>(requestKeys.list(projectId));
    if (current?.some((r) => r.id === change.id)) {
      setCachedRequests(projectId, current.filter((r) => r.id !== change.id));
    }
    return;
  }
  const current = queryClient.getQueryData<SavedRequest[]>(requestKeys.list(projectId));
  if (!current) return;
  let incoming: SavedRequest;
  try {
    incoming = toSavedRequest(change.record);
  } catch {
    return;
  }
  // A request of another project's collection is not ours.
  if (!cachedCollections(projectId).some((c) => c.id === incoming.collectionId)) return;
  const known = current.find((r) => r.id === incoming.id);
  // Never replace a row with an older version (the echo of our own write).
  if (known && known.version > incoming.version) return;
  upsertCachedRequest(projectId, incoming);
}
