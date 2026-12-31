import { queryClient } from "../../../lib/query";
import type { ProjectChange } from "../../project/project";
import { toConnection, type StreamConnection } from "./models";

export const connectionKeys = {
  list: (projectId: string) => ["stream-connections", projectId] as const,
};

const cached = (projectId: string): StreamConnection[] | undefined =>
  queryClient.getQueryData<StreamConnection[]>(connectionKeys.list(projectId));

export function upsertCachedConnection(connection: StreamConnection): void {
  const list = cached(connection.projectId);
  // Nothing loaded yet: the first load will include it.
  if (!list) return;
  const known = list.find((c) => c.id === connection.id);
  // Never replace a row with an older version (the echo of our own write).
  if (known && known.version > connection.version) return;
  queryClient.setQueryData(
    connectionKeys.list(connection.projectId),
    known ? list.map((c) => (c.id === connection.id ? connection : c)) : [...list, connection],
  );
}

export function removeCachedConnection(projectId: string, id: string): void {
  const list = cached(projectId);
  if (list?.some((c) => c.id === id)) {
    queryClient.setQueryData(
      connectionKeys.list(projectId),
      list.filter((c) => c.id !== id),
    );
  }
}

/** Applies another person's change. */
export function applyStreamConnectionChange(projectId: string, change: ProjectChange): void {
  if (change.table !== "stream_connections") return;
  // Deletes reach every listener of the table; ids of other projects are not in the list.
  if (change.type === "delete") {
    removeCachedConnection(projectId, change.id);
    return;
  }
  let incoming: StreamConnection;
  try {
    incoming = toConnection(change.record);
  } catch {
    return;
  }
  if (incoming.projectId === projectId) upsertCachedConnection(incoming);
}
