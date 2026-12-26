import { useQuery } from "@tanstack/react-query";

import { queryClient, unwrap } from "../../../lib/query";
import type { ProjectChange } from "../../project/project";
import { useCurrentProject } from "../../project/project";
import { getCollectionService } from "./instance";
import { toCollection, type Collection } from "./models";

export const collectionKeys = {
  list: (projectId: string) => ["collections", projectId] as const,
};

const byPosition = (list: Collection[]) => list.toSorted((a, b) => a.position - b.position);

/** The open project's collections, in order. */
export function useCollections() {
  const projectId = useCurrentProject().data?.id;
  return useQuery<Collection[]>({
    queryKey: collectionKeys.list(projectId ?? ""),
    queryFn: () => unwrap(getCollectionService().list(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}

export const cachedCollections = (projectId: string): Collection[] =>
  queryClient.getQueryData<Collection[]>(collectionKeys.list(projectId)) ?? [];

export function setCachedCollections(projectId: string, list: Collection[]): void {
  queryClient.setQueryData(collectionKeys.list(projectId), list);
}

/** Applies another person's change to the cache. Port of `CollectionsNotifier._apply`. */
export function applyCollectionChange(projectId: string, change: ProjectChange): void {
  if (change.table !== "collections") return;
  const current = queryClient.getQueryData<Collection[]>(collectionKeys.list(projectId));
  if (!current) return;
  if (change.type === "delete") {
    // The event carries only the key and is not filtered by project: ignore ids we do not hold.
    if (current.some((c) => c.id === change.id)) setCachedCollections(projectId, current.filter((c) => c.id !== change.id));
    return;
  }
  let incoming: Collection;
  try {
    incoming = toCollection(change.record);
  } catch {
    return;
  }
  const known = current.find((c) => c.id === incoming.id);
  // Never replace a row with an older version (the echo of our own write).
  if (known && known.version > incoming.version) return;
  setCachedCollections(
    projectId,
    byPosition(known ? current.map((c) => (c.id === incoming.id ? incoming : c)) : [...current, incoming]),
  );
}
