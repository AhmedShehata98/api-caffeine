import { useQuery } from "@tanstack/react-query";

import { validExpressions } from "../../../lib/ipc/pipelines";
import { unwrap } from "../../../lib/query";
import { useActiveEnvironmentId, useEnvironments } from "../../environments/environments";
import { environmentExpression } from "../services/variables";

/** Variables of the selected environment that a binding can name, by key. */
export function useUsableVariables() {
  const id = useActiveEnvironmentId();
  const environments = useEnvironments();
  const environment = environments.data?.find((e) => e.id === id);
  const variables = new Map(
    (environment?.variables ?? [])
      .filter((v) => v.enabled && !v.missingOnDevice && v.key.trim() !== "")
      .map((v) => [v.key.trim(), v.secret]),
  );
  const keys = [...variables.keys()];
  const valid = useQuery<boolean[]>({
    queryKey: ["usable-variables", keys],
    queryFn: () => unwrap(validExpressions(keys.map(environmentExpression))),
  });
  return {
    selected: id !== null,
    loading: id !== null && environments.isPending,
    error: id === null ? null : environments.error,
    retry: () => void environments.refetch(),
    missing: id !== null && !environments.isPending && environment === undefined,
    variables: keys.filter((_, i) => valid.data?.[i]).map((key) => ({ key, secret: variables.get(key) === true })),
  };
}
