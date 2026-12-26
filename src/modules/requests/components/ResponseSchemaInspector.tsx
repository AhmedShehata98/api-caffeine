import { CircleAlert, CircleCheck, Info } from "lucide-react";
import { useState } from "react";

import type { SchemaIssue, SchemaTestResult } from "../../../lib/ipc/bindings/schema_test";
import { smallTextButtonClass } from "../../../components/buttons";
import { schemaIssuePath } from "../services/schemaIssues";

export interface ShownSchemaResult extends SchemaTestResult {
  /** The schema this test ran with. */
  schemaSource: string;
}

interface Props {
  result: ShownSchemaResult;
  /** The schema in the editor now. */
  currentSource: string;
  validUtf8: boolean;
  onEdit: () => void;
  onIssue: (issue: SchemaIssue) => void;
}

function statusText(result: SchemaTestResult, validUtf8: boolean): string {
  switch (result.status) {
    case "passed":
      return "Schema passed";
    case "failed":
      return "Schema failed";
    case "skipped":
      return "Skipped · No body expected";
    case "invalidSchema":
      return "Test couldn’t run · Invalid schema";
    case "invalidResponse":
      return validUtf8 ? "Test couldn’t run · Invalid JSON" : "Test couldn’t run · Invalid UTF-8";
    case "incomplete":
      return "Test couldn’t complete";
    default:
      return "Schema test";
  }
}

/** The schema verdict under the response, with the issues it found. Port of `ResponseSchemaInspector`. */
export function ResponseSchemaInspector({ result, currentSource, validUtf8, onEdit, onIssue }: Props) {
  const [expanded, setExpanded] = useState(true);
  const failed = result.status !== "passed" && result.status !== "skipped";
  const Icon = failed ? CircleAlert : result.status === "passed" ? CircleCheck : Info;
  const color = failed ? "text-error" : "";
  const canEdit = result.status === "invalidSchema" || result.status === "failed";
  return (
    <section aria-label="Schema test" className="border-t border-outline-variant bg-surface-low">
      <div role="status" className="flex items-center gap-2 px-2 py-1">
        <Icon size={18} aria-hidden className={`shrink-0 ${color}`} />
        <span className={`min-w-0 flex-1 truncate text-title-s ${color}`}>{statusText(result, validUtf8)}</span>
        {result.issues.length > 0 ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className={smallTextButtonClass}
          >
            {expanded ? "Hide issues" : "Show issues"}
          </button>
        ) : null}
        {canEdit ? (
          <button
            type="button"
            onClick={onEdit}
            className={smallTextButtonClass}
          >
            Edit schema
          </button>
        ) : null}
      </div>
      {result.schemaSource !== currentSource ? (
        <p className="truncate px-2 text-xs text-on-surface-variant">Schema changed since this response</p>
      ) : null}
      {result.incomplete ? <p className="truncate px-2 text-xs text-on-surface-variant">Issue list is incomplete</p> : null}
      {expanded && result.issues.length > 0 ? (
        <ul className="max-h-[120px] overflow-y-auto">
          {result.issues.map((issue, i) => {
            const missing = issue.path.length > issue.anchor.length;
            return (
              // Issues have no id; the list is replaced as a whole.
              // oxlint-disable-next-line react/no-array-index-key
              <li key={i}>
                <button
                  type="button"
                  onClick={() => onIssue(issue)}
                  className="state-layer flex w-full flex-col items-start px-4 py-1 text-left focus-visible:-outline-offset-2"
                >
                  <span className="w-full truncate font-mono text-sm">{schemaIssuePath(issue.path)}</span>
                  <span className="w-full truncate text-xs text-on-surface-variant">
                    {missing ? `${issue.condition} · Linked to ${schemaIssuePath(issue.anchor)}` : issue.condition}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
