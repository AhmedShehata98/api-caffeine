import { useQuery } from "@tanstack/react-query";
import { create } from "zustand";

import { createDebouncer } from "../../lib/debounce";
import { queryClient, unwrap } from "../../lib/query";
import { useToasts } from "../../lib/ui/toast";
import { useCurrentProject, type ProjectChange } from "../project/project";
import { discardEnvironmentEdits, useEnvironmentEdits } from "./edits";
import { getEnvironmentService } from "./instance";
import { environmentValues, type Environment } from "./models";
import { applyVariables, noVariables, type VariableValues } from "./resolver";

export const environmentKeys = {
  list: (projectId: string) => ["environments", projectId] as const,
};

/** The open project's environments with this device's secret values attached. */
export function useEnvironments() {
  const projectId = useCurrentProject().data?.id;
  return useQuery<Environment[]>({
    queryKey: environmentKeys.list(projectId ?? ""),
    queryFn: async () => {
      const list = await unwrap(getEnvironmentService().list(projectId ?? ""));
      dropMissingEdits(projectId ?? "", list);
      return list;
    },
    enabled: projectId !== undefined,
  });
}

export const cachedEnvironments = (projectId: string): Environment[] =>
  queryClient.getQueryData<Environment[]>(environmentKeys.list(projectId)) ?? [];

/** Edits of an environment that is gone, for example deleted by a teammate, have nothing left to save to. */
function dropMissingEdits(projectId: string, list: Environment[]): void {
  const { edits } = useEnvironmentEdits.getState();
  if (edits?.projectId !== projectId || list.some((e) => e.id === edits.environmentId)) return;
  discardEnvironmentEdits();
  useToasts.getState().show(`"${edits.name}" is no longer available, so its unsaved changes were dropped.`);
}

/** Stores the new list. A selected environment that was deleted, here or by a teammate, is no longer selected. */
export function setCachedEnvironments(projectId: string, list: Environment[]): void {
  const { id, select } = useActiveEnvironmentId.getState();
  const has = (environments: Environment[]) => environments.some((e) => e.id === id);
  if (has(cachedEnvironments(projectId)) && !has(list)) select(null);
  dropMissingEdits(projectId, list);
  queryClient.setQueryData(environmentKeys.list(projectId), list);
}

/** Which environment variables resolve against. Port of `ActiveEnvironmentIdNotifier`. */
export const useActiveEnvironmentId = create<{ id: string | null; select: (id: string | null) => void }>((set) => ({
  id: null,
  select: (id) => set({ id }),
}));

/** The chosen environment, or null when none is chosen or it is not in this project. */
export function useActiveEnvironment(): Environment | null {
  const id = useActiveEnvironmentId((s) => s.id);
  const environments = useEnvironments().data ?? [];
  return environments.find((e) => e.id === id) ?? null;
}

/** Values for `{{variables}}`: the active environment's, else none. */
export function useVariableValues(): VariableValues {
  const environment = useActiveEnvironment();
  return environment ? environmentValues(environment) : noVariables;
}

/** What a send needs from the active environment, read now (outside React). */
export function activeEnvironmentSnapshot(projectId: string): { values: Record<string, string>; missingSecrets: string[] } {
  const id = useActiveEnvironmentId.getState().id;
  const environment = cachedEnvironments(projectId).find((e) => e.id === id);
  if (!environment) return { values: {}, missingSecrets: [] };
  const missing = environment.variables
    .filter((v) => v.enabled && v.secret && v.missingOnDevice && v.key.trim() !== "")
    .map((v) => v.key.trim());
  return { values: Object.fromEntries(environmentValues(environment)), missingSecrets: missing };
}

/** `{{baseUrl}}` of the active environment, for the status bar. */
export function useActiveBaseUrl(): string | null {
  const values = useVariableValues();
  if (!values.has("baseUrl")) return null;
  const url = applyVariables(values, "{{baseUrl}}");
  return url === "" ? null : url;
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
