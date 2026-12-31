/** What makes a CodeMirror editor a JSON input: brackets that close, suggestions, checks and layout. */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { linter } from "@codemirror/lint";
import type { Extension } from "@codemirror/state";
import { keymap, type EditorView } from "@codemirror/view";

import { formatJson, jsonProblem, stringAt, type JsonProblem } from "./jsonText";

/** Inserts the name and leaves the cursor after its closing quote, ready for the colon. */
function applyName(view: EditorView, { label }: Completion, from: number, to: number): void {
  const closed = view.state.sliceDoc(to, to + 1) === '"';
  view.dispatch({
    changes: { from, to, insert: closed ? label : `${label}"` },
    selection: { anchor: from + label.length + 1 },
    userEvent: "input.complete",
  });
}

/** Suggests the names used elsewhere in the document inside a name, and the keywords as a value. */
export function completeJson(context: CompletionContext): CompletionResult | null {
  const string = stringAt(context.state.doc.toString(), context.pos);
  if (string) {
    return string.names && { from: string.from, options: string.names.map((label) => ({ label, type: "property", apply: applyName })) };
  }
  const word = context.matchBefore(/[a-z]+/);
  if (!word) return null;
  return { from: word.from, options: ["true", "false", "null"].map((label) => ({ label, type: "keyword" })) };
}

/** Lays the text out. Answers false, and changes nothing, when it is not JSON. */
export function formatView(view: EditorView): boolean {
  const text = view.state.doc.toString();
  const formatted = formatJson(text);
  if (formatted === null) return false;
  if (formatted !== text) view.dispatch({ changes: { from: 0, to: text.length, insert: formatted } });
  return true;
}

/** `onProblem` hears the result of each check, shortly after typing stops. */
export const jsonEditing = (onProblem: (problem: (JsonProblem & { line: number }) | null) => void): Extension => [
  closeBrackets(),
  keymap.of([...closeBracketsKeymap, { key: "Shift-Alt-f", run: (view) => (formatView(view), true) }]),
  autocompletion({ override: [completeJson], icons: false }),
  linter(
    (view) => {
      const problem = jsonProblem(view.state.doc.toString());
      onProblem(problem && { ...problem, line: view.state.doc.lineAt(problem.from).number });
      return problem ? [{ from: problem.from, to: problem.to, severity: "error", message: problem.message }] : [];
    },
    { delay: 300 },
  ),
];
