import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { queryClient, unwrap } from "../../../lib/query";
import { useCollections } from "../../collections/collections";
import { useCurrentProject } from "../../project/project";
import { getSavedRequestService } from "../services/instance";
import type { SavedRequest } from "../services/models";
import { requestKeys } from "../services/cache";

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
