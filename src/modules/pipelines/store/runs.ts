import { create } from "zustand";

import type { StepResult } from "../../../lib/ipc/pipelines";
import type { Result } from "../../../lib/ipc/result";
import { runSavedPipeline } from "../services/instance";
import { stepsOf, type Pipeline } from "../services/models";

/** The session's one run: bounded, redacted results only. Port of `PipelineRunController`. */
export interface Run {
  /** Counts runs, so the console can tell a new one from an update. */
  id: number;
  pipelineId: string;
  projectId: string;
  revision: number;
  running: boolean;
  stopping: boolean;
  cancelledBeforeStart: boolean;
  /** The user closed the console while this run was going, so a failure does not reopen it. */
  collapsedDuringRun: boolean;
  failure: string | null;
  status: "passed" | "failed" | "cancelled" | null;
  steps: Record<string, StepResult>;
  startedAt: number;
  elapsedMs: number;
}

export const useRun = create<{ run: Run | null }>(() => ({ run: null }));

let count = 0;
let controller: AbortController | null = null;

const blank = (stepId: string, status: StepResult["status"]): StepResult => ({
  stepId,
  status,
  failure: null,
  skipReason: null,
  durationMs: null,
  httpStatus: null,
  sensitiveInputs: false,
  responsePreview: null,
  assertions: [],
  assertionsTruncated: false,
  request: null,
  schema: null,
});

export const isRunning = (): boolean => useRun.getState().run?.running === true;

export async function startRun(input: {
  pipeline: Pipeline;
  environmentId: string | null;
  productionConfirmed: boolean;
  defaultTimeoutMs: number;
}): Promise<void> {
  if (isRunning()) return;
  const { pipeline } = input;
  const signal = new AbortController();
  controller = signal;
  count += 1;
  const id = count;
  const steps = Object.fromEntries(
    (stepsOf(pipeline) ?? []).map((s) => [s.id, blank(s.id, s.enabled ? "pending" : "disabled")]),
  );
  const startedAt = performance.now();
  useRun.setState({
    run: {
      id,
      pipelineId: pipeline.id,
      projectId: pipeline.projectId,
      revision: pipeline.revision,
      running: true,
      stopping: false,
      cancelledBeforeStart: false,
      collapsedDuringRun: false,
      failure: null,
      status: null,
      steps,
      startedAt,
      elapsedMs: 0,
    },
  });
  /** Ignored once the run was cleared or replaced. */
  const update = (change: (run: Run) => Partial<Run>) =>
    useRun.setState(({ run }) => ({ run: run?.id === id ? { ...run, ...change(run) } : run }));

  let outcome: Result<{ status: NonNullable<Run["status"]>; steps: StepResult[] }>;
  try {
    outcome = await runSavedPipeline({
      ...input,
      signal: signal.signal,
      onStep: (step) => update((run) => ({ steps: { ...run.steps, [step.stepId]: step } })),
    });
  } catch {
    outcome = { ok: false, failure: { kind: "unexpected", message: "Could not run pipeline." } };
  }
  update((run) => {
    const done = { running: false, stopping: false, elapsedMs: Math.round(performance.now() - startedAt) };
    if (outcome.ok) {
      const results = Object.fromEntries(outcome.value.steps.map((s) => [s.stepId, s]));
      return { ...done, status: outcome.value.status, steps: { ...run.steps, ...results } };
    }
    return signal.signal.aborted
      ? { ...done, cancelledBeforeStart: true }
      : { ...done, failure: outcome.failure.message };
  });
}

export function cancelRun(): void {
  const run = useRun.getState().run;
  if (!run?.running || run.stopping) return;
  useRun.setState({ run: { ...run, stopping: true } });
  controller?.abort();
}

export function collapseDuringRun(): void {
  const run = useRun.getState().run;
  if (run?.running) useRun.setState({ run: { ...run, collapsedDuringRun: true } });
}

/** Stops and forgets the run, when the account or project changes. */
export function clearRun(): void {
  controller?.abort();
  controller = null;
  useRun.setState({ run: null });
}

/** Results of an edited pipeline no longer describe it. */
export function forgetResults(pipelineId: string): void {
  const run = useRun.getState().run;
  if (run?.pipelineId === pipelineId && !run.running) clearRun();
}
