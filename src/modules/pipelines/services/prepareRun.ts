import { activeEnvironmentId, getEnvironmentService } from "../../environments/environments";
import { askConfirm } from "../../../components/dialog/dialogs";
import { showFailure } from "../../../components/toast/toast";
import type { Pipeline } from "./models";

export interface PreparedRun {
  environmentId: string | null;
  productionConfirmed: boolean;
}

/**
 * The environment a run would use, with the question a production one needs.
 * Null when the run must not start; the reason has been shown, or the user said no.
 */
export async function prepareRun(pipeline: Pipeline): Promise<PreparedRun | null> {
  const environmentId = activeEnvironmentId(pipeline.projectId);
  if (environmentId === null) return { environmentId, productionConfirmed: false };
  const listed = await getEnvironmentService().list(pipeline.projectId);
  if (!listed.ok) {
    showFailure(listed.failure);
    return null;
  }
  const environment = listed.value.find((e) => e.id === environmentId && e.projectId === pipeline.projectId);
  if (!environment) {
    showFailure({ kind: "validation", message: "Environment is missing or inaccessible." });
    return null;
  }
  if (!environment.isProduction) return { environmentId, productionConfirmed: false };
  const confirmed = await askConfirm({
    title: "Run in production?",
    message: `Run "${pipeline.name}" using "${environment.name}"? Requests may change real data.`,
    confirmLabel: "Run pipeline",
  });
  return confirmed ? { environmentId, productionConfirmed: true } : null;
}
