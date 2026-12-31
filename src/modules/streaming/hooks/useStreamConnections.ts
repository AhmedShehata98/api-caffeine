import { skipToken, useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { useCurrentProject } from "../../project/project";
import { connectionKeys } from "../services/cache";
import { getStreamConnectionRepository } from "../services/instance";

/** The saved connections of the open project. */
export function useStreamConnections() {
  const projectId = useCurrentProject().data?.id;
  return useQuery({
    queryKey: connectionKeys.list(projectId ?? ""),
    queryFn: projectId ? () => unwrap(getStreamConnectionRepository().list(projectId)) : skipToken,
  });
}
