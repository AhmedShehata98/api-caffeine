import { useQuery } from "@tanstack/react-query";

import { sampleResponseFields, validExpressions, type ResponseField } from "../../lib/ipc/pipelines";
import { unwrap } from "../../lib/query";
import { useActiveEnvironmentId, useEnvironments } from "../environments/environments";
import type { StepSummary } from "./models";

export const environmentExpression = (key: string) => `{{env[${JSON.stringify(key)}]}}`;

export const responseExpression = (stepId: string, field: string, suffix = "") =>
  `{{steps[${JSON.stringify(stepId)}].response.${field}${suffix}}}`;

/** Enabled steps before this one whose ID is not shared. */
export function earlierSteps(steps: StepSummary[], stepId: string): StepSummary[] {
  const index = steps.findIndex((s) => s.id === stepId);
  return index < 0
    ? []
    : steps.slice(0, index).filter((s) => s.enabled && steps.filter((other) => other.id === s.id).length === 1);
}

/** The text with `expression` in place of the selection, and where the cursor goes. */
export function insertVariable(
  text: string,
  selection: { start: number; end: number },
  expression: string,
  jsonValue: boolean,
) {
  let inserted = expression;
  if (jsonValue) {
    const encoded = JSON.stringify(expression);
    inserted = insideJsonString(text, selection.start) ? encoded.slice(1, -1) : encoded;
  }
  return {
    text: text.slice(0, selection.start) + inserted + text.slice(selection.end),
    cursor: selection.start + inserted.length,
  };
}

function insideJsonString(text: string, end: number) {
  let quoted = false;
  let escaped = false;
  for (const character of text.slice(0, end)) {
    if (escaped) escaped = false;
    else if (quoted && character === "\\") escaped = true;
    else if (character === '"') quoted = !quoted;
  }
  return quoted;
}

/** Variables of the selected environment that a binding can name, by key. */
export function useUsableVariables() {
  const id = useActiveEnvironmentId((state) => state.id);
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

/** Fields of the latest run's response. A cut preview is not offered. */
export function useSampleFields(preview: { text: string; truncated: boolean } | null | undefined): ResponseField[] {
  const text = preview && !preview.truncated ? preview.text : null;
  const fields = useQuery<ResponseField[]>({
    queryKey: ["sample-fields", text],
    queryFn: () => unwrap(sampleResponseFields(text ?? "")),
    enabled: text !== null,
    gcTime: 0,
  });
  return fields.data ?? [];
}
