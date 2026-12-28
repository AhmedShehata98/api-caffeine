import { useQuery } from "@tanstack/react-query";

import type { SavedRequest } from "../../requests/requests";
import { savedDestinations } from "../../../lib/ipc/pipelines";
import { unwrap } from "../../../lib/query";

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
