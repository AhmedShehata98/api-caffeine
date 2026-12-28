import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { useCurrentProject } from "../../project/project";
import { getCollectionService } from "../services/instance";
import type { Collection } from "../services/models";
import { collectionKeys } from "../services/cache";

/** The open project's collections, in order. */
export function useCollections() {
  const projectId = useCurrentProject().data?.id;
  return useQuery<Collection[]>({
    queryKey: collectionKeys.list(projectId ?? ""),
    queryFn: () => unwrap(getCollectionService().list(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}
