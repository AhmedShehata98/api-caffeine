import { useNavigate } from "@tanstack/react-router";
import { CircleAlert, ClipboardCheck, ListPlus, Play, Plus, Square } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { activeEnvironmentId, getEnvironmentService } from "../../environments/environments";
import { useCanEdit, viewerTooltip } from "../../project/project";
import { openSavedRequest, requestPath, useSavedRequests, type SavedRequest } from "../../requests/requests";
import { useSettingsStore } from "../../settings/settings";
import { stepDependents, type StepEdit } from "../../../lib/ipc/pipelines";
import type { Result } from "../../../lib/ipc/result";
import { askConfirm } from "../../../components/dialog/dialogs";
import { filledButtonClass, outlinedButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { showFailure } from "../../../components/toast/toast";
import { EmptyView } from "../../../components/StateView";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { discardDraft, flushDraft, queueEdit, useDrafts } from "../store/drafts";
import { getPipelineService } from "../services/instance";
import { stepsOf, type Pipeline, type StepSummary } from "../services/models";
import { PreflightDialog } from "./PreflightDialog";
import { putPipeline, refreshPipelines } from "../services/cache";
import { BodyOverrideDialog, KeyedOverrideDialog } from "./OverrideDialogs";
import { OutputsDialog } from "./OutputsDialog";
import { PreviewDialog } from "./PreviewDialog";
import { RequestPickerDialog } from "./RequestPickerDialog";
import { RunConsole } from "./RunConsole";
import { runMessage } from "../services/runText";
import { cancelRun, startRun, useRun } from "../store/runs";
import { StepInspector } from "./StepInspector";
import { type InspectorTab } from "../constants/inspectorTabs";
import { inspectorTabs } from "../constants/inspectorTabs";
import { StepList, type StepAction } from "./StepList";
import type { DetailAction } from "./StepTabs";
import { AssertionDialog, SensitivePathsDialog } from "./TestDialogs";
import { TextEditDialog } from "./TextEditDialog";
import { usePreflight } from "../hooks/usePreflight";
import { useStepDetails } from "../hooks/useStepDetails";
import { useDestinations } from "../hooks/useDestinations";

/** Where each kind of issue is fixed. */
const tabFor = {
  request: "config",
  url: "inputs",
  header: "inputs",
  query: "inputs",
  body: "inputs",
  assertions: "tests",
  timeout: "advanced",
} as const;

interface Props {
  pipeline: Pipeline;
  /** A step to focus, such as one added from the sidebar. */
  initialFocusId: string | null;
}

const refuse = (message: string) => showFailure({ kind: "validation", message });

function Hotkeys({ onKey }: { onKey: (event: KeyboardEvent) => void }) {
  const handle = useEffectEvent(onKey);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => handle(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
  return null;
}

/** The steps of one pipeline and the settings of the selected step. */
export function PipelineEditor({ pipeline, initialFocusId }: Props) {
  const navigate = useNavigate();
  const requests = useSavedRequests();
  const defaultTimeout = useSettingsStore((s) => s.settings.timeoutSeconds);
  const destinations = useDestinations(requests.data);
  const details = useStepDetails(pipeline, requests.data);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState(initialFocusId);
  const [working, setBusy] = useState(false);
  const draft = useDrafts((state) => state.drafts[pipeline.id]);
  const run = useRun((state) => state.run);
  const running = run?.running === true;
  /** This pipeline's run, if the session's one is it. */
  const own = run?.pipelineId === pipeline.id ? run : null;
  /** An unsaved edit or a run locks further changes, as in the Dart app. */
  const busy = working || running || draft !== undefined;
  /** Viewers read and run the steps but do not change them. */
  const canEdit = useCanEdit();
  const locked = busy || !canEdit;
  /** False once another pipeline or project is on screen. */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const preflight = usePreflight(pipeline, requests);
  const [checking, setChecking] = useState(false);
  const [tab, setTab] = useState<InspectorTab>("config");
  /** The open dialog of the Inputs, Outputs or Tests tab, or the preview. */
  const [detail, setDetail] = useState<{ action: DetailAction; step: StepSummary } | null>(null);
  /** Null is closed; a step ID replaces that step's request, "" adds a step. */
  const [picking, setPicking] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: "rename" | "timeout"; step: StepSummary } | null>(null);
  const shownChecking = useDialogValue(checking);
  const shownDetail = useDialogValue(detail);
  const shownPicking = useDialogValue(picking);
  const shownEditing = useDialogValue(editing);

  const steps = stepsOf(pipeline);
  if (!steps) return <p className="m-auto text-sm">This pipeline has an unsupported or invalid definition.</p>;
  const byId = new Map(requests.data.map((r) => [r.id, r]));
  const selected = steps.find((s) => s.id === selectedId) ?? null;

  /** Shows what was saved, or reloads after a refusal. */
  const settle = async (change: Promise<Result<Pipeline>>) => {
    setBusy(true);
    const result = await change;
    if (result.ok) putPipeline(result.value);
    else refreshPipelines(pipeline.projectId);
    setBusy(false);
    return result;
  };
  const report = async (change: Promise<Result<Pipeline>>) => {
    const result = await settle(change);
    if (!result.ok) showFailure(result.failure);
  };

  const issues = preflight.state === "ready" ? preflight.issues : [];
  const issueCounts = new Map<string, number>();
  for (const { stepId } of issues) {
    if (stepId !== null) issueCounts.set(stepId, (issueCounts.get(stepId) ?? 0) + 1);
  }

  /** Menu and drag changes show at once and save a moment later. */
  const queue = async (change: StepEdit) => {
    setBusy(true);
    const next = await getPipelineService().change(pipeline, change);
    if (next.ok) queueEdit(pipeline, next.value);
    else showFailure(next.failure);
    setBusy(false);
  };

  const remove = async (step: StepSummary) => {
    const dependents = await stepDependents(pipeline.formatVersion, pipeline.definition, step.id);
    if (!dependents.ok) {
      showFailure(dependents.failure);
      return;
    }
    const names = steps
      .filter((s) => dependents.value.includes(s.id))
      .map((s) => s.name)
      .join(", ");
    const warning = names === "" ? "" : `\n\nDependent steps: ${names}. Their bindings must be repaired.`;
    const confirmed = await askConfirm({
      title: "Remove step",
      message: `Remove "${step.name}"? The original request remains intact.${warning}`,
      confirmLabel: "Remove",
      destructive: true,
    });
    if (confirmed) await queue({ kind: "remove", stepId: step.id });
  };

  const act = (step: StepSummary, action: StepAction) => {
    if (locked) return;
    const service = getPipelineService();
    switch (action.kind) {
      case "rename":
      case "timeout":
        setEditing({ kind: action.kind, step });
        break;
      case "remove":
        void remove(step);
        break;
      case "duplicate":
        void report(service.duplicateStep(pipeline, step.id));
        break;
      case "toggle":
        void queue({ kind: "setEnabled", stepId: step.id, enabled: !step.enabled });
        break;
      case "move":
        void queue({ kind: "move", stepId: step.id, index: action.index });
        break;
    }
  };

  const onDetail = (step: StepSummary, action: DetailAction) => {
    if (action.kind === "reset") {
      void queue({ kind: "resetOverride", stepId: step.id, target: action.target, name: action.name });
    } else if (action.kind === "removeAssertion") {
      void queue({ kind: "removeAssertion", stepId: step.id, assertionId: action.id });
    } else {
      setDetail({ action, step });
    }
  };

  /** Saves what a dialog built, and keeps it open when that is refused. */
  const store = (change: StepEdit) => settle(getPipelineService().edit(pipeline, change));

  const detailDialog = () => {
    if (!shownDetail) return null;
    const { action, step } = shownDetail;
    const found = details[step.id];
    const request = byId.get(step.requestId);
    const previews = Object.fromEntries(
      Object.values(own?.steps ?? {}).map((result) => [result.stepId, result.responsePreview]),
    );
    const context = { steps, stepId: step.id, requests: byId, details, previews };
    const onClose = () => setDetail(null);
    const setOverride = (item: unknown) => store({ kind: "setOverride", stepId: step.id, item });
    switch (action.kind) {
      case "override":
        return (
          <KeyedOverrideDialog
            kind={action.target}
            existing={action.existing}
            context={context}
            save={setOverride}
            onClose={onClose}
          />
        );
      case "body": {
        const bodyType = found?.body.bodyType;
        if (!found || !bodyType) return null;
        return (
          <BodyOverrideDialog
            body={found.body}
            context={context}
            save={(item) => settle(getPipelineService().setBodyOverride(pipeline, step, bodyType, item))}
            onClose={onClose}
          />
        );
      }
      case "assertion":
        return (
          <AssertionDialog
            existing={action.existing}
            save={(assertion) => store({ kind: "saveAssertion", stepId: step.id, assertion })}
            onClose={onClose}
          />
        );
      case "paths":
        return (
          <SensitivePathsDialog
            initial={found?.sensitivePaths ?? ""}
            save={(text) => store({ kind: "setSensitivePaths", stepId: step.id, text })}
            onClose={onClose}
          />
        );
      case "outputs":
        return (
          <OutputsDialog
            stepId={step.id}
            fields={found?.schemaFields ?? []}
            preview={previews[step.id]}
            onClose={onClose}
          />
        );
      case "preview":
        return request ? (
          <PreviewDialog pipeline={pipeline} stepId={step.id} request={request} onClose={onClose} />
        ) : null;
      default:
        return null;
    }
  };

  const canRun = preflight.state === "ready" && preflight.issues.length === 0 && !busy;

  const start = async () => {
    const environmentId = activeEnvironmentId(pipeline.projectId);
    let productionConfirmed = false;
    if (environmentId !== null) {
      const listed = await getEnvironmentService().list(pipeline.projectId);
      if (!listed.ok) {
        showFailure(listed.failure);
        return;
      }
      const environment = listed.value.find((e) => e.id === environmentId && e.projectId === pipeline.projectId);
      if (!environment) {
        refuse("Environment is missing or inaccessible.");
        return;
      }
      if (environment.isProduction) {
        productionConfirmed = await askConfirm({
          title: "Run in production?",
          message: `Run "${pipeline.name}" using "${environment.name}"? Requests may change real data.`,
          confirmLabel: "Run pipeline",
        });
        if (!productionConfirmed) return;
      }
    }
    if (!mounted.current || activeEnvironmentId(pipeline.projectId) !== environmentId) {
      refuse("Project or environment changed. Try again.");
      return;
    }
    void startRun({ pipeline, environmentId, productionConfirmed, defaultTimeoutMs: defaultTimeout * 1000 });
  };

  const launch = async () => {
    setBusy(true);
    try {
      await start();
    } finally {
      setBusy(false);
    }
  };

  /** Ctrl+Enter runs, Ctrl+S saves, Insert adds, Ctrl+PageUp/Down and Escape drive the inspector. */
  const onKey = (event: KeyboardEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("[role=dialog], [role=alertdialog], [role=menu], input, textarea, select")) return;
    if (event.ctrlKey && event.key === "Enter" && canRun) void launch();
    else if (event.ctrlKey && event.key.toLowerCase() === "s") void flushDraft(pipeline.id);
    else if (event.key === "Insert" && !locked) setPicking("");
    else if (event.ctrlKey && selected && (event.key === "PageDown" || event.key === "PageUp")) {
      const step = event.key === "PageDown" ? 1 : inspectorTabs.length - 1;
      setTab(inspectorTabs[(inspectorTabs.indexOf(tab) + step) % inspectorTabs.length] ?? "config");
    } else if (event.key === "Escape" && selected && !event.defaultPrevented) setSelectedId(null);
    else return;
    event.preventDefault();
  };
  const pick = async (request: SavedRequest): Promise<Result<unknown> | null> => {
    const service = getPipelineService();
    const step = steps.find((s) => s.id === picking);
    if (!step) {
      const added = await settle(service.addStep(pipeline, request));
      if (added.ok) {
        setSelectedId(null);
        setFocusId(stepsOf(added.value)?.at(-1)?.id ?? null);
      }
      return added;
    }
    if (step.requestId === request.id) return { ok: true, value: undefined };
    const confirmed = await askConfirm({
      title: "Replace request",
      message: `Replace the request for "${step.name}"? The step keeps its overrides and tests. Review them for the new request.`,
      confirmLabel: "Replace",
    });
    if (!confirmed) return null;
    return settle(service.replaceRequest(pipeline, step.id, request.id));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <Hotkeys onKey={onKey} />
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-headline text-title-l">{pipeline.name}</h2>
        {own?.running ? (
          <button type="button" disabled={own.stopping} onClick={cancelRun} className={outlinedButtonClass}>
            <Square size={16} aria-hidden /> {own.stopping ? "Stopping" : "Stop"}
          </button>
        ) : (
          <button
            type="button"
            title="Run pipeline (Ctrl+Enter)"
            disabled={!canRun}
            onClick={() => void launch()}
            className={filledButtonClass}
          >
            <Play size={16} aria-hidden /> Run pipeline
          </button>
        )}
      </div>
      {draft?.failure ? (
        <div className="flex items-center gap-2 text-sm">
          <p role="alert" className="line-clamp-2 min-w-0 flex-1 text-error">
            Save failed: {draft.failure}
          </p>
          <button type="button" className={textButtonClass} onClick={() => void flushDraft(pipeline.id)}>
            Retry save
          </button>
          <button type="button" className={textButtonClass} onClick={() => discardDraft(pipeline.id)}>
            Discard
          </button>
        </div>
      ) : (
        <p role="status" className="text-xs text-on-surface-variant">
          {working || draft?.saving ? "Saving…" : draft ? "Unsaved changes" : "Saved"}
        </p>
      )}
      {own && runMessage(own) !== "" ? (
        <p role="status" className={`mt-2 text-sm ${!own.running && (own.failure !== null || own.status === "failed") ? "text-error" : ""}`}>
          {runMessage(own)}
        </p>
      ) : null}
      <div className="mt-3 mb-2 flex items-center gap-2">
        <h3 className="flex-1 text-title-m">Steps</h3>
        <button type="button" onClick={() => setChecking(true)} className={textButtonClass}>
          <ClipboardCheck size={18} aria-hidden /> Check pipeline
        </button>
        <button
          type="button"
          title={canEdit ? "Add step (Insert)" : viewerTooltip}
          disabled={locked}
          onClick={() => setPicking("")}
          className={textButtonClass}
        >
          <Plus size={18} aria-hidden /> Add step
        </button>
      </div>
      <p aria-live="polite" className="mb-2 flex items-center gap-1 text-xs text-on-surface-variant min-h-4">
        {preflight.state === "loading" ? (
          "Checking pipeline…"
        ) : preflight.state === "error" ? (
          "Pipeline check unavailable. Open Check pipeline to retry."
        ) : issues.length > 0 ? (
          <>
            <CircleAlert size={14} aria-hidden className="text-error" />
            {issues.length} {issues.length === 1 ? "issue" : "issues"}
          </>
        ) : null}
      </p>
      {steps.length === 0 ? (
        <EmptyView icon={ListPlus} message="This pipeline has no steps yet." />
      ) : (
        <div className="flex min-h-0 flex-1 gap-3">
          <StepList
            steps={steps}
            requests={byId}
            loading={requests.isLoading}
            details={details}
            destinations={destinations}
            selectedId={selected?.id ?? null}
            focusId={focusId}
            busy={locked}
            issueCounts={issueCounts}
            results={own?.steps}
            onSelect={(stepId) => {
              if (selectedId === null) setTab("config");
              setSelectedId(stepId);
            }}
            onAction={act}
          />
          {selected ? (
            <StepInspector
              key={selected.id}
              step={selected}
              tab={tab}
              onTab={setTab}
              onDetail={(action) => onDetail(selected, action)}
              request={byId.get(selected.requestId)}
              loading={requests.isLoading}
              details={details[selected.id]}
              lastRequest={own?.steps[selected.id]?.request}
              destination={destinations.get(selected.requestId) ?? ""}
              defaultTimeoutSeconds={defaultTimeout}
              busy={locked}
              onClose={() => setSelectedId(null)}
              onAction={(action) => act(selected, action)}
              onReplace={() => setPicking(selected.id)}
              onOpenRequest={(request) => {
                openSavedRequest(request);
                void navigate({ to: requestPath });
              }}
            />
          ) : null}
        </div>
      )}
      {own ? (
        <RunConsole
          run={own}
          steps={steps}
          onInspect={(stepId) => {
            setSelectedId(stepId);
            setFocusId(stepId);
          }}
        />
      ) : null}
      {shownChecking ? (
        <PreflightDialog
          preflight={preflight}
          steps={steps}
          onClose={() => setChecking(false)}
          onSelect={(issue) => {
            setChecking(false);
            setTab(tabFor[issue.target ?? "request"]);
            setSelectedId(issue.stepId);
            setFocusId(issue.stepId);
          }}
        />
      ) : null}
      {detailDialog()}
      {shownPicking === null ? null : <RequestPickerDialog pick={pick} onClose={() => setPicking(null)} />}
      {shownEditing === null ? null : (
        <TextEditDialog
          title={shownEditing.kind === "rename" ? "Rename step" : "Step timeout"}
          label={shownEditing.kind === "rename" ? "Step name" : "Milliseconds (blank uses default)"}
          confirmLabel={shownEditing.kind === "rename" ? "Rename" : "Save"}
          initialValue={shownEditing.kind === "rename" ? shownEditing.step.name : (shownEditing.step.timeoutMs?.toString() ?? "")}
          save={(text) => {
            const service = getPipelineService();
            return settle(
              shownEditing.kind === "rename"
                ? service.renameStep(pipeline, shownEditing.step.id, text)
                : service.setTimeout(pipeline, shownEditing.step.id, text),
            );
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
