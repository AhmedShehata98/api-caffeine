/**
 * `{{variable}}` expansion for the UI (URL chips, the base URL in the status bar).
 * The same rules live in Rust (`crates/core/src/variables.rs`), which sends requests;
 * both read `migration/fixtures/workspace.json`, written by the Dart resolver.
 */
const pattern = /\{\{\s*([^{}\s]+)\s*\}\}/g;

export interface ResolvedText {
  text: string;
  unresolved: string[];
}

export type VariableValues = ReadonlyMap<string, string>;

export const noVariables: VariableValues = new Map();

export function resolveVariables(values: VariableValues, input: string): ResolvedText {
  const unresolved: string[] = [];
  const text = expand(values, input, [], unresolved);
  return { text, unresolved };
}

export const applyVariables = (values: VariableValues, input: string): string => resolveVariables(values, input).text;

/** Every distinct name in `input`, in order of first appearance. */
export function variableNamesIn(input: string): string[] {
  return [...new Set([...input.matchAll(pattern)].map((m) => m[1] ?? ""))];
}

function expand(values: VariableValues, input: string, stack: string[], unresolved: string[]): string {
  // A function replacer, so `$1` in a value is text and not a replacement pattern.
  return input.replace(pattern, (whole, name: string) => {
    const value = values.get(name);
    if (value === undefined || stack.includes(name)) {
      if (!unresolved.includes(name)) unresolved.push(name);
      return whole;
    }
    return expand(values, value, [...stack, name], unresolved);
  });
}
