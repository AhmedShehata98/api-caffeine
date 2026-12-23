import { ExternalLink, Eye, Pencil, Replace, Timer, Trash2, X } from "lucide-react";
import { Tabs } from "radix-ui";

import type { SavedRequest } from "../requests/requests";
import type { Diagnostics, StepDetails } from "../../lib/ipc/pipelines";
import { MethodPill } from "../../lib/ui/MethodPill";
import type { StepSummary } from "./models";
import { RequestDiagnostics } from "./PreviewDialog";
import type { StepAction } from "./StepList";
import { AssertionsSection, InputsTab, OutputsTab, type DetailAction } from "./StepTabs";

export const inspectorTabs = ["config", "inputs", "outputs", "tests", "advanced"] as const;
export type InspectorTab = (typeof inspectorTabs)[number];
const tabLabels: Record<InspectorTab, string> = {
  config: "Config",
  inputs: "Inputs",
  outputs: "Outputs",
  tests: "Tests",
  advanced: "Advanced",
};

interface Props {
  step: StepSummary;
  request: SavedRequest | undefined;
  loading: boolean;
  details: StepDetails | undefined;
  /** What the latest run prepared for this step. */
  lastRequest: Diagnostics | null | undefined;
  destination: string;
  defaultTimeoutSeconds: number;
  busy: boolean;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  onDetail: (action: DetailAction) => void;
  onClose: () => void;
  onAction: (action: StepAction) => void;
  onReplace: () => void;
  onOpenRequest: (request: SavedRequest) => void;
}

const bodyLabels: Record<string, string> = {
  none: "None",
  json: "JSON",
  formData: "form-data",
  urlEncoded: "x-www-form-urlencoded",
  raw: "Raw",
};
const tabClass = "flex-1 truncate border-b-2 border-transparent py-2 text-xs data-[state=active]:border-primary";
const contentClass = "min-h-0 flex-1 space-y-3 overflow-y-auto pt-3";
const linkClass = "flex items-center gap-2 py-1 text-sm text-primary disabled:opacity-50";
const iconClass = "rounded-full p-1.5 hover:bg-surface-high disabled:opacity-50";

function schemaLine(request: SavedRequest): string {
  if (!request.draft.responseSchemaEnabled) return "Schema validation: Disabled · inherited";
  if (request.draft.responseSchemaSource.trim() === "") return "Schema validation: Enabled · empty schema";
  return "Schema validation: Enabled · inherited";
}

/** One step's settings. */
export function StepInspector(props: Props) {
  const { step, request, loading, details, destination, busy, onDetail, onClose, onAction, onReplace, onOpenRequest } = props;
  const timeout = step.timeoutMs === null ? `${props.defaultTimeoutSeconds} s · default` : `${step.timeoutMs} ms`;
  return (
    <aside aria-label="Step details" className="flex w-[320px] shrink-0 flex-col border-l border-outline-variant pl-3">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-medium">Step details</h3>
        <button type="button" aria-label="Close step details" onClick={onClose} className={iconClass}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm">{step.name}</p>
        <button
          type="button"
          aria-label="Rename step"
          disabled={busy}
          onClick={() => onAction({ kind: "rename" })}
          className={iconClass}
        >
          <Pencil size={16} aria-hidden />
        </button>
      </div>
      <Tabs.Root
        value={props.tab}
        onValueChange={(value) => props.onTab(inspectorTabs.find((tab) => tab === value) ?? "config")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <Tabs.List aria-label="Step settings" className="flex border-b border-outline-variant">
          {inspectorTabs.map((tab) => (
            <Tabs.Trigger key={tab} value={tab} className={tabClass}>
              {tabLabels[tab]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="config" className="min-h-0 flex-1 space-y-3 overflow-y-auto pt-3">
          <label className="flex items-center justify-between text-sm">
            {step.enabled ? "Enabled" : "Disabled"}
            <input
              type="checkbox"
              role="switch"
              aria-label={step.enabled ? "Disable step" : "Enable step"}
              checked={step.enabled}
              disabled={busy}
              onChange={() => onAction({ kind: "toggle" })}
            />
          </label>
          <p className="text-sm font-medium">Saved request</p>
          {request ? (
            <div className="space-y-1 text-xs text-on-surface-variant">
              <p className="truncate text-sm text-on-surface">{request.name}</p>
              <p className="flex items-center gap-2">
                <MethodPill method={request.draft.method} />
                <span className="truncate font-mono">{destination}</span>
              </p>
              <p className="truncate">{details?.authSummary}</p>
              <p className="truncate">Body type: {bodyLabels[request.draft.body.type]} · saved request</p>
              <p className="truncate" title={`Content-Type: ${details?.contentTypeSource ?? ""}`}>
                Content-Type: {details?.contentTypeSource}
              </p>
              <p className="truncate">
                Saved headers: {request.draft.headers.filter((h) => h.enabled).length} · values hidden
              </p>
              <p className="truncate">{schemaLine(request)}</p>
              <button type="button" className={linkClass} onClick={() => onDetail({ kind: "preview" })}>
                <Eye size={16} aria-hidden /> Preview request
              </button>
              <button type="button" className={linkClass} onClick={() => onOpenRequest(request)}>
                <ExternalLink size={16} aria-hidden /> Open original request
              </button>
            </div>
          ) : loading ? (
            <p className="text-sm">Loading request…</p>
          ) : (
            <>
              <p className="text-sm text-error">Request is missing or inaccessible.</p>
              <button type="button" disabled={busy} className={linkClass} onClick={() => onAction({ kind: "remove" })}>
                <Trash2 size={16} aria-hidden /> Remove step
              </button>
            </>
          )}
          <button type="button" disabled={busy} className={linkClass} onClick={onReplace}>
            <Replace size={16} aria-hidden /> Replace request
          </button>
          {props.lastRequest ? (
            <details className="text-sm">
              <summary className="cursor-pointer truncate py-1">Latest prepared request</summary>
              <RequestDiagnostics request={props.lastRequest} />
            </details>
          ) : (
            <p className="text-sm">Effective request available after execution.</p>
          )}
          <p className="text-xs text-on-surface-variant">The pipeline uses the saved request configuration.</p>
        </Tabs.Content>
        <Tabs.Content value="inputs" className={contentClass}>
          <InputsTab step={step} details={details} busy={busy} onDetail={onDetail} />
        </Tabs.Content>
        <Tabs.Content value="outputs" className={contentClass}>
          <OutputsTab step={step} details={details} busy={busy} onDetail={onDetail} />
        </Tabs.Content>
        <Tabs.Content value="tests" className={contentClass}>
          {request ? (
            <div className="space-y-1 text-xs text-on-surface-variant">
              <p className="truncate">{schemaLine(request)}</p>
              <button type="button" className={linkClass} onClick={() => onOpenRequest(request)}>
                <ExternalLink size={16} aria-hidden /> Open original request
              </button>
            </div>
          ) : null}
          <AssertionsSection step={step} details={details} busy={busy} onDetail={onDetail} />
        </Tabs.Content>
        <Tabs.Content value="advanced" className="min-h-0 flex-1 space-y-3 overflow-y-auto pt-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-medium">Timeout</span>
            <span className="min-w-0 flex-1 truncate">{timeout}</span>
            <button
              type="button"
              aria-label="Set step timeout"
              disabled={busy}
              onClick={() => onAction({ kind: "timeout" })}
              className={iconClass}
            >
              <Timer size={16} aria-hidden />
            </button>
          </div>
          <p className="truncate text-xs text-on-surface-variant">Failure policy: Stop and skip later steps</p>
        </Tabs.Content>
      </Tabs.Root>
    </aside>
  );
}
