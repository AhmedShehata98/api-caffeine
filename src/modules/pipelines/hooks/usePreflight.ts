import { useQuery } from "@tanstack/react-query";

import { environmentValues, useActiveEnvironmentId, useEnvironments } from "../../environments/environments";
import type { SavedRequest } from "../../requests/requests";
import { checkPipeline, type Issue } from "../../../lib/ipc/pipelines";
import { failureMessage, unwrap } from "../../../lib/query";
import type { Pipeline } from "../services/models";

export type Preflight =
  | { state: "loading" }
  | { state: "error"; message: string; retry: () => void }
  | { state: "ready"; issues: Issue[] };

/** Live checks against the selected environment and the saved requests. */
export function usePreflight(
  pipeline: Pipeline,
  requests: { data: SavedRequest[]; isLoading: boolean; error: unknown },
): Preflight {
  const environmentId = useActiveEnvironmentId();
  const environments = useEnvironments();
  const environment = environments.data?.find((e) => e.id === environmentId && e.projectId === pipeline.projectId);
  const drafts = Object.fromEntries(requests.data.map((r) => [r.id, r.draft]));
  const values = environment ? Object.fromEntries(environmentValues(environment)) : {};
  const missing = (environment?.variables ?? [])
    .filter((v) => v.enabled && v.secret && v.missingOnDevice)
    .map((v) => v.key.trim());

  const waiting = requests.isLoading || (environmentId !== null && environments.isPending);
  const unavailable = environmentId !== null && !waiting && !environment;
  const check = useQuery<Issue[]>({
    queryKey: ["pipeline-check", pipeline.definition, drafts, values, missing],
    queryFn: () =>
      unwrap(checkPipeline(pipeline.formatVersion, pipeline.definition, drafts, values, missing)),
    enabled: !waiting && !unavailable,
    gcTime: 0,
    // The last answer stays while an edit is checked, so the screen does not jump.
    placeholderData: (previous) => previous,
  });

  const error = requests.error ?? (environmentId === null ? null : environments.error) ?? check.error;
  if (error) {
    return {
      state: "error",
      message: failureMessage(error),
      retry: () => void Promise.all([environments.refetch(), check.refetch()]),
    };
  }
  if (unavailable) {
    const message = "Selected environment is missing or inaccessible.";
    return { state: "ready", issues: [{ message, stepId: null, target: null }] };
  }
  return check.data ? { state: "ready", issues: check.data } : { state: "loading" };
}
