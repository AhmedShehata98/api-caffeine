import type { McpOutputDiagnostics } from "../../../lib/ipc/mcp";

const shownFindings = 20;

/** How a result's structured content fits the tool's output schema. Advisory only. */
export function OutputSchemaNotice({ check }: { check: McpOutputDiagnostics }) {
  const warning = check.status === "missing" || check.status === "invalid";
  return (
    <div className="space-y-1 py-3 text-sm">
      <p className={`truncate ${warning ? "text-status-4xx" : ""}`} title={check.message}>
        {check.message}
      </p>
      {check.fields.slice(0, shownFindings).map((field) => (
        <p key={field.path} className="truncate font-mono text-xs" title={`${field.path}: ${field.message}`}>
          {field.path}: {field.message}
        </p>
      ))}
      {check.fields.length > shownFindings ? (
        <p className="text-xs">{check.fields.length - shownFindings} more schema findings.</p>
      ) : null}
    </div>
  );
}
