import { useQuery } from "@tanstack/react-query";

import type { SavedRequest } from "../../requests/requests";
import { describeSteps, savedDestinations, type StepDetails } from "../../../lib/ipc/pipelines";
import { unwrap } from "../../../lib/query";
import type { Pipeline } from "../services/models";

/** Each saved URL with its path and query hidden, by request ID. */
export function useDestinations(requests: SavedRequest[]): Map<string, string> {
  const urls = requests.map((r) => r.draft.url);
  const { data } = useQuery<string[]>({
    queryKey: ["saved-destinations", urls],
    queryFn: () => unwrap(savedDestinations(urls)),
    gcTime: 0,
  });
  return new Map(requests.map((r, index) => [r.id, data?.[index] ?? ""]));
}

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
