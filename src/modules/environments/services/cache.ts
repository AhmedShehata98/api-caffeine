import { createDebouncer } from "../../../lib/debounce";
import { queryClient } from "../../../lib/query";
import { useToasts } from "../../../components/toast/toast";
import type { ProjectChange } from "../../project/project";
import { discardEnvironmentEdits, useEnvironmentEdits } from "../store/edits";
import { getEnvironmentService } from "./instance";
import { environmentValues, type Environment } from "./models";
import { activeEnvironmentId, selectEnvironment } from "../store/selection";

export const environmentKeys = {
  list: (projectId: string) => ["environments", projectId] as const,
};

export const cachedEnvironments = (projectId: string): Environment[] =>
  queryClient.getQueryData<Environment[]>(environmentKeys.list(projectId)) ?? [];

/** An environment that is gone, for example deleted by a teammate, can be neither selected nor saved to. */
export function forgetMissing(projectId: string, list: Environment[]): void {
  const selected = activeEnvironmentId(projectId);
  if (selected !== null && !list.some((e) => e.id === selected)) selectEnvironment(projectId, null);
  const { edits } = useEnvironmentEdits.getState();
  if (edits?.projectId !== projectId || list.some((e) => e.id === edits.environmentId)) return;
  discardEnvironmentEdits();
  useToasts.getState().show(`"${edits.name}" is no longer available, so its unsaved changes were dropped.`);
}

/** Stores the new list. */
export function setCachedEnvironments(projectId: string, list: Environment[]): void {
  forgetMissing(projectId, list);
  queryClient.setQueryData(environmentKeys.list(projectId), list);
}

/** What a send needs from the active environment, read now (outside React). */
export function activeEnvironmentSnapshot(projectId: string): {
  values: Record<string, string>;
  secretNames: string[];
  missingSecrets: string[];
} {
  const id = activeEnvironmentId(projectId);
  const environment = cachedEnvironments(projectId).find((e) => e.id === id);
  if (!environment) return { values: {}, secretNames: [], missingSecrets: [] };
  const secrets = environment.variables.filter((v) => v.enabled && v.secret && v.key.trim() !== "");
  return {
    values: Object.fromEntries(environmentValues(environment)),
    secretNames: secrets.filter((v) => !v.missingOnDevice).map((v) => v.key.trim()),
    missingSecrets: secrets.filter((v) => v.missingOnDevice).map((v) => v.key.trim()),
  };
}

const refresh = createDebouncer(300);

/**
 * Teammates' changes to environments or their variables: one refetch per burst.
 * Port of `EnvironmentsNotifier.build`'s listener.
 */
export function scheduleEnvironmentRefresh(projectId: string, change: ProjectChange): void {
  if (change.table !== "environments" && change.table !== "env_vars") return;
  const cached = queryClient.getQueryData<Environment[]>(environmentKeys.list(projectId));
  if (!cached) return;
  // Deletes of environments we do not hold are not ours to refresh for.
  if (change.type === "delete" && change.table === "environments" && !cached.some((e) => e.id === change.id)) return;
  refresh.run(() => {
    void getEnvironmentService()
      .list(projectId)
      .then((result) => {
        if (result.ok) setCachedEnvironments(projectId, result.value);
      });
  });
}
