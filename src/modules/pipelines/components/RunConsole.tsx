import { Check, ChevronDown, ChevronUp } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";

import type { StepResult } from "../../../lib/ipc/pipelines";
import { textButtonClass } from "../../../components/dialog/Dialog";
import { menuContentClass, menuItemClass } from "../../../components/menu";
import type { StepSummary } from "../services/models";
import { RequestDiagnostics } from "./PreviewDialog";
import { collapseDuringRun, type Run } from "../store/runs";

const failureLabels = {
  binding: "Invalid or missing binding",
  unauthorized: "Request inaccessible",
  timeout: "Timeout",
  transport: "Transport error",
  httpStatus: "HTTP status",
  assertion: "Assertion failed",
  schema: "Schema validation failed",
  resourceLimit: "Resource limit",
  internal: "Internal error",
} as const;

const schemaLabels = {
  checking: "Checking",
  passed: "Passed",
  failed: "Failed",
  skipped: "Skipped",
  invalidSchema: "Invalid schema",
  invalidResponse: "Invalid response",
  incomplete: "Incomplete",
} as const;

const assertionLabels = {
  passed: "Passed",
  failed: "Failed",
  missingValue: "Value missing",
  invalidResponse: "Invalid response",
  invalidAssertion: "Invalid assertion",
} as const;

const statusLabels = {
  pending: "Pending",
  running: "Running",
  passed: "Passed",
  failed: "Failed",
  skipped: "Skipped",
  disabled: "Disabled",
  cancelled: "Cancelled",
} as const;

export function stepStatusText(result: StepResult): string {
  let label: string = statusLabels[result.status];
  if (result.status === "skipped" && result.skipReason !== null) {
    label += result.skipReason === "cancelled" ? " · run cancelled" : " · earlier step failed";
  }
  return result.durationMs === null ? label : `${label} · ${result.durationMs} ms`;
}

/** The line under the pipeline name. Port of `PipelineRunStatusView`. */
export function runMessage(run: Run): string {
  if (run.stopping) return "Stopping pipeline. Editing is locked.";
  if (run.running) return "Running pipeline. Editing is locked.";
  if (run.cancelledBeforeStart) return "Pipeline cancelled.";
  if (run.failure !== null) return run.failure;
  if (run.status === null) return "";
  return { passed: "Pipeline passed.", failed: "Pipeline failed.", cancelled: "Pipeline cancelled." }[run.status];
}

const displayUnits = 16000;

/** Never cuts a character in half. */
function shown(text: string): string {
  if (text.length <= displayUnits) return text;
  const last = text.charCodeAt(displayUnits - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? displayUnits - 1 : displayUnits);
}

function StepDetails({ result }: { result: StepResult }) {
  const preview = result.responsePreview;
  const text = preview ? shown(preview.text) : "";
  return (
    <div className="space-y-2">
      <p>{stepStatusText(result)}</p>
      {result.failure === null ? null : <p>Failure: {failureLabels[result.failure]}</p>}
      {result.httpStatus === null ? null : <p>HTTP {result.httpStatus}</p>}
      {result.schema === null ? null : (
        <div>
          <p>Schema: {schemaLabels[result.schema.status]}</p>
          {result.schema.incomplete ? <p>Schema validation was incomplete.</p> : null}
        </div>
      )}
      {result.request === null ? null : <RequestDiagnostics request={result.request} />}
      {result.assertions.length === 0 ? null : (
        <div>
          <p>Assertions</p>
          {result.assertions.map((a, index) => (
            // Results have no ID and keep their order.
            // oxlint-disable-next-line react/no-array-index-key
            <div key={index}>
              <p>
                {index + 1}. {a.isStatus ? "Status" : "JSON body"}: {assertionLabels[a.status]}
              </p>
              <p>Expected: {a.expected ?? "[hidden]"}</p>
              <p>Actual: {a.actual ?? "[hidden]"}</p>
            </div>
          ))}
          {result.assertionsTruncated ? <p>Additional assertion results omitted.</p> : null}
        </div>
      )}
      {preview === null ? null : (
        <div>
          <p>Response preview (redacted where detected)</p>
          {preview.truncated || text.length < preview.text.length ? <p>Preview truncated.</p> : null}
          <pre className="mt-1 font-mono text-xs break-all whitespace-pre-wrap select-text">{text}</pre>
        </div>
      )}
    </div>
  );
}

function Elapsed({ run }: { run: Run }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!run.running) return undefined;
    const timer = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(timer);
  }, [run.running]);
  const time = run.running
    ? `${Math.max(0, Math.floor((now - run.startedAt) / 1000))} s elapsed`
    : `${run.elapsedMs} ms elapsed`;
  return (
    <p className="truncate">
      Revision {run.revision} · {time}
    </p>
  );
}

interface Props {
  run: Run;
  steps: StepSummary[];
  onInspect: (stepId: string) => void;
}

/** Session-only results under the editor. Port of `PipelineExecutionConsole`. */
export function RunConsole({ run, steps, onInspect }: Props) {
  const [chosen, setChosen] = useState<{ run: number; stepId: string } | null>(null);
  const [view, setView] = useState({ run: run.id, expanded: false, seenFailure: false });
  const results = Object.values(run.steps);
  const failed = run.failure !== null || results.some((r) => r.status === "failed");
  // Opens once per run, on the first failure, unless the user closed it during that run.
  const opening = failed && (view.run !== run.id || !view.seenFailure);
  if (view.run !== run.id || opening) {
    setView({ run: run.id, seenFailure: failed, expanded: (opening && !run.collapsedDuringRun) || view.expanded });
  }

  const available = steps.filter((s) => run.steps[s.id]);
  const withStatus = (status: StepResult["status"]) => available.find((s) => run.steps[s.id]?.status === status);
  const selected =
    (chosen?.run === run.id ? available.find((s) => s.id === chosen.stepId) : undefined) ??
    withStatus("failed") ??
    withStatus("running") ??
    withStatus("cancelled") ??
    available[0];
  const result = selected ? run.steps[selected.id] : undefined;
  const count = (status: StepResult["status"]) => results.filter((r) => r.status === status).length;
  const cancelled = count("cancelled");

  return (
    <section aria-label="Execution console" className="mt-2 border-t border-outline-variant text-sm">
      <button
        type="button"
        aria-expanded={view.expanded}
        onClick={() => {
          if (view.expanded) collapseDuringRun();
          setView({ ...view, expanded: !view.expanded });
        }}
        className="state-layer flex h-10 w-full items-center justify-between rounded-tag px-2 focus-visible:-outline-offset-2"
      >
        <span className="truncate text-title-s">Execution console · session only</span>
        {view.expanded ? <ChevronDown size={18} aria-hidden /> : <ChevronUp size={18} aria-hidden />}
      </button>
      {view.expanded ? (
        <div className="flex h-[190px] flex-col px-2">
          <p className="truncate">
            {count("passed")} passed · {count("failed")} failed · {count("skipped")} skipped · {count("disabled")}{" "}
            disabled{cancelled === 0 ? "" : ` · ${cancelled} cancelled`}
          </p>
          <Elapsed run={run} />
          {run.failure === null ? null : <p className="line-clamp-2 text-error">{run.failure}</p>}
          {selected && result ? (
            <>
              <div className="flex items-center gap-2">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      aria-label="Step result"
                      title="Select step result"
                      className="state-layer flex h-8 min-w-0 flex-1 items-center gap-1 rounded-card border border-input-border px-3 text-left"
                    >
                      <span className="min-w-0 flex-1 truncate">{selected.name}</span>
                      <ChevronDown size={16} aria-hidden />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content className={`${menuContentClass} w-72`}>
                      {available.map((s) => (
                        <DropdownMenu.Item
                          key={s.id}
                          data-current={s.id === selected.id}
                          className={menuItemClass}
                          onSelect={() => setChosen({ run: run.id, stepId: s.id })}
                        >
                          <span className="w-[18px] shrink-0">
                            {s.id === selected.id ? <Check size={18} aria-hidden /> : null}
                          </span>
                          <span className="truncate">{s.name}</span>
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
                <button type="button" className={textButtonClass} onClick={() => onInspect(selected.id)}>
                  Inspect step
                </button>
              </div>
              <div
                key={selected.id}
                role="region"
                aria-label="Step result details"
                tabIndex={0}
                className="min-h-0 flex-1 overflow-y-auto pt-2 focus-visible:-outline-offset-2"
              >
                <StepDetails result={result} />
              </div>
            </>
          ) : (
            <p>No step results available.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
