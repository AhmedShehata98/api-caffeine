import { forgetResults } from "../store/runs";
import { createDebouncer } from "../../../lib/debounce";
import { queryClient } from "../../../lib/query";
import type { ProjectChange } from "../../project/project";
import type { Pipeline } from "./models";

export const listKey = (projectId: string) => ["pipelines", projectId] as const;

export function refreshPipelines(projectId: string): void {
  void queryClient.invalidateQueries({ queryKey: listKey(projectId) });
}

/** Shows a saved pipeline at once, so the next change starts from its revision. */
export function putPipeline(saved: Pipeline): void {
  forgetResults(saved.id);
  queryClient.setQueryData<Pipeline[]>(listKey(saved.projectId), (list) =>
    list?.map((p) => (p.id === saved.id ? saved : p)),
  );
  refreshPipelines(saved.projectId);
}

const refresh = createDebouncer(300);

/** Teammates' changes to pipelines: one quiet refetch per burst. */
export function applyPipelineChange(projectId: string, change: ProjectChange): void {
  if (change.table !== "pipelines") return;
  const cached = queryClient.getQueryData<Pipeline[]>(listKey(projectId));
  // Deletes of pipelines we do not hold are not ours to refresh for.
  if (change.type === "delete" && !cached?.some((p) => p.id === change.id)) return;
  refresh.run(() => refreshPipelines(projectId));
}
