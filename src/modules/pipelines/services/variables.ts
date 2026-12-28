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
