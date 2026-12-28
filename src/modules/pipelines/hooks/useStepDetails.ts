import { useQuery } from "@tanstack/react-query";

import type { SavedRequest } from "../../requests/requests";
import { describeSteps, type StepDetails } from "../../../lib/ipc/pipelines";
import { unwrap } from "../../../lib/query";
import type { Pipeline } from "../services/models";

/** What each step inherits from its saved request, by step ID. */
export function useStepDetails(pipeline: Pipeline, requests: SavedRequest[]): Record<string, StepDetails> {
  const drafts = Object.fromEntries(requests.map((r) => [r.id, r.draft]));
  const { data } = useQuery<Record<string, StepDetails>>({
    queryKey: ["step-details", pipeline.definition, drafts],
    queryFn: () => unwrap(describeSteps(pipeline.formatVersion, pipeline.definition, drafts)),
    gcTime: 0,
    placeholderData: (previous) => previous,
  });
  return data ?? {};
}
