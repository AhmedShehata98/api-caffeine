import type { EditorView } from "@codemirror/view";
import { graphqlLanguageSupport } from "cm6-graphql";
import { useEffect, useMemo, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { CodeView } from "../../../components/CodeView";
import { selectClass } from "../../../components/forms";
import { separatorClass } from "../../../components/separator";
import { jsonProblem } from "../../../lib/jsonText";
import { listOperations, variablesProblem } from "../services/document";
import { useQueryJump } from "../store/queryJump";

const queryExtensions = graphqlLanguageSupport();

interface Props {
  query: string;
  variables: string;
  operationName: string;
  onChange: (change: { query?: string; variables?: string; operationName?: string }) => void;
}

/** The query, the choice of operation when there are several, and the variables under it. */
export function QueryEditor({ query, variables, operationName, onChange }: Props) {
  const [view, setView] = useState<EditorView | null>(null);
  const target = useQueryJump((s) => s.target);
  const named = useMemo(() => (listOperations(query) ?? []).filter((o) => o.name !== ""), [query]);
  // A syntax error is shown by the editor itself.
  const problem = jsonProblem(variables) ? null : variablesProblem(variables);

  useEffect(() => {
    if (!view || !target) return;
    const line = view.state.doc.line(Math.max(1, Math.min(target.line, view.state.doc.lines)));
    const anchor = Math.min(line.from + Math.max(0, target.column - 1), line.to);
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
    view.focus();
    useQueryJump.setState({ target: null });
  }, [view, target]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {named.length > 1 ? (
        <label className="flex shrink-0 items-center gap-2 px-2 pt-2 text-label-l">
          Operation
          <select
            className={`${selectClass} min-w-0 flex-1`}
            value={named.some((o) => o.name === operationName) ? operationName : ""}
            onChange={(e) => onChange({ operationName: e.target.value })}
          >
            <option value="" disabled>
              Choose an operation
            </option>
            {named.map((o) => (
              <option key={o.name} value={o.name}>
                {o.name} ({o.type})
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <Group orientation="vertical" className="min-h-0 flex-1">
        <Panel defaultSize="65%" minSize={80}>
          <div className="h-full p-2">
            <CodeView
              label="GraphQL query"
              value={query}
              extensions={queryExtensions}
              placeholder={"query {\n  \n}"}
              onChange={(text) => onChange({ query: text })}
              onView={setView}
            />
          </div>
        </Panel>
        <Separator aria-label="Resize the variables panel" className={`h-1.5 cursor-row-resize ${separatorClass}`} />
        <Panel minSize={80}>
          <div className="flex h-full min-h-0 flex-col px-2 pb-2">
            <h2 className="shrink-0 py-1 text-title-s">Variables</h2>
            <div className="min-h-0 flex-1">
              <CodeView
                label="GraphQL variables"
                value={variables}
                language="json"
                placeholder="{ }"
                onChange={(text) => onChange({ variables: text })}
              />
            </div>
            {problem ? (
              <p role="status" className="shrink-0 pt-1 text-xs text-error">
                {problem}
              </p>
            ) : null}
          </div>
        </Panel>
      </Group>
    </div>
  );
}
