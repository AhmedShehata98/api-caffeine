import { textButtonClass } from "../../../components/dialog/Dialog";
import { ContentBlockView } from "./ContentBlockView";
import { JsonResult } from "./JsonResult";
import { OutputSchemaNotice } from "./OutputSchemaNotice";
import type { ToolWork } from "../store/toolWork";

interface Props {
  serverId: string;
  connection: number;
  work: ToolWork;
  onClear: () => void;
  onOpenResources?: () => void;
}

/** The result of the last tool call. Port of the result part of `McpToolsView`. */
export function ToolResult({ serverId, connection, work, onClear, onOpenResources }: Props) {
  const { outcome } = work;
  if (outcome === null) return null;
  const call = outcome.ok ? outcome.value : null;
  return (
    <section aria-label="Tool result" className="mt-8 space-y-3 border-t border-outline-variant pt-6">
      <div className="flex items-center gap-3">
        <h3 className="min-w-0 flex-1 truncate font-headline text-title-l">Result · {work.submitted?.name ?? ""}</h3>
        <span className="text-sm">{work.durationMs ?? 0} ms</span>
        <button type="button" className={textButtonClass} onClick={onClear}>
          Clear result
        </button>
      </div>
      {outcome.ok ? null : (
        <p role="alert" className="text-sm text-error">
          {outcome.failure.message}
        </p>
      )}
      {call ? (
        <>
          <p role="status" className={`text-sm ${call.isError ? "text-error" : "text-status-2xx"}`}>
            {call.notice ?? (call.isError ? "Tool error" : "Success")}
          </p>
          {call.outputCheck ? <OutputSchemaNotice check={call.outputCheck} /> : null}
          {call.content.map((block, index) => (
            <div key={`${work.revision}-${index}`} className="py-2">
              <ContentBlockView
                serverId={serverId}
                connection={connection}
                block={block}
                onOpenResources={onOpenResources}
              />
            </div>
          ))}
          {call.structuredText !== null ? (
            <div className="space-y-2">
              <h4 className="text-title-m">Structured content</h4>
              <JsonResult text={call.structuredText} label="Structured content" copyLabel="Copy structured content" />
            </div>
          ) : null}
          <JsonResult text={call.rawText} label="Result JSON" />
        </>
      ) : null}
    </section>
  );
}
