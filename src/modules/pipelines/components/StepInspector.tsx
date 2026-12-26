import { ExternalLink, Eye, Pencil, Replace, Timer, Trash2, X } from "lucide-react";
import { Tabs } from "radix-ui";

import type { SavedRequest } from "../../requests/requests";
import type { Diagnostics, StepDetails } from "../../../lib/ipc/pipelines";
import { smallTextButtonClass } from "../../../components/buttons";
import { IconButton } from "../../../components/IconButton";
import { MethodPill } from "../../../components/MethodPill";
import { Switch } from "../../../components/Switch";
import { tabClass, tabListClass } from "../../../components/tabs";
import type { StepSummary } from "../services/models";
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
const inspectorTabClass = `${tabClass} min-w-0 flex-1 justify-center px-1! text-label-m!`;
const contentClass = "min-h-0 flex-1 space-y-3 overflow-y-auto pt-3";
const linkClass = `${smallTextButtonClass} -ml-3 flex!`;

function schemaLine(request: SavedRequest): string {
  if (!request.draft.responseSchemaEnabled) return "Schema validation: Disabled · inherited";
  if (request.draft.responseSchemaSource.trim() === "") return "Schema validation: Enabled · empty schema";
  return "Schema validation: Enabled · inherited";
}

/** One step's settings. */
export function StepInspector(props: Props) {
  const { step, request, loading, details, destination, busy, onDetail, onClose, onAction, onReplace, onOpenRequest } =
    props;
  const timeout = step.timeoutMs === null ? `${props.defaultTimeoutSeconds} s · default` : `${step.timeoutMs} ms`;
  return (
    <aside aria-label="Step details" className="flex w-80 shrink-0 flex-col border-l border-outline-variant pl-3">
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-title-m">Step details</h3>
        <IconButton icon={X} label="Close step details" size="dense" onClick={onClose} />
      </div>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm">{step.name}</p>
        <IconButton
          icon={Pencil}
          label="Rename step"
          size="dense"
          disabled={busy}
          onClick={() => onAction({ kind: "rename" })}
        />
      </div>
      <Tabs.Root
        value={props.tab}
        onValueChange={(value) => props.onTab(inspectorTabs.find((tab) => tab === value) ?? "config")}
        className="flex min-h-0 flex-1 flex-col"
      >
        <Tabs.List aria-label="Step settings" className={tabListClass}>
          {inspectorTabs.map((tab) => (
            <Tabs.Trigger key={tab} value={tab} className={inspectorTabClass}>
              {tabLabels[tab]}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="config" className="min-h-0 flex-1 space-y-3 overflow-y-auto pt-3">
          <Switch
            label="Enabled"
            ariaLabel="Step enabled"
            checked={step.enabled}
            disabled={busy}
            onCheckedChange={() => onAction({ kind: "toggle" })}
          />
          <p className="text-title-s">Saved request</p>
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
            <span className="text-title-s">Timeout</span>
            <span className="min-w-0 flex-1 truncate">{timeout}</span>
            <IconButton
              icon={Timer}
              label="Set step timeout"
              size="dense"
              disabled={busy}
              onClick={() => onAction({ kind: "timeout" })}
            />
          </div>
          <p className="truncate text-xs text-on-surface-variant">Failure policy: Stop and skip later steps</p>
        </Tabs.Content>
      </Tabs.Root>
    </aside>
  );
}
