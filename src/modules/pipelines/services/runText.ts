import type { StepResult } from "../../../lib/ipc/pipelines";
import type { Run } from "../store/runs";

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
