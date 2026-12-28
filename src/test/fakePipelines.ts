import { storageFailure } from "../lib/failure";
import { fail, ok } from "../lib/ipc/result";
import type { Pipeline } from "../modules/pipelines/services/models";
import type { PipelineRepository } from "../modules/pipelines/services/repository";

/** Pipelines kept in memory, with the revision check of the real table. */
export function memoryPipelines(initial: Pipeline[] = []): PipelineRepository & { rows: Pipeline[] } {
  const rows = [...initial];
  let next = 1;
  return {
    rows,
    list: (projectId, pipelineId) =>
      Promise.resolve(
        ok(rows.filter((p) => p.projectId === projectId && (pipelineId === undefined || p.id === pipelineId))),
      ),
    create({ projectId, name, definition = { steps: [] } }) {
      const row: Pipeline = { id: `pl-${next++}`, projectId, name, formatVersion: 1, revision: 1, definition };
      rows.push(row);
      return Promise.resolve(ok(row));
    },
    save({ pipeline, name, definition }) {
      const at = rows.findIndex((p) => p.id === pipeline.id && p.revision === pipeline.revision);
      if (at < 0) {
        return Promise.resolve(fail(storageFailure("Pipeline changed or is no longer accessible. Reload before saving.")));
      }
      const row = { ...pipeline, name, definition, revision: pipeline.revision + 1 };
      rows[at] = row;
      return Promise.resolve(ok(row));
    },
    delete(projectId, id) {
      const at = rows.findIndex((p) => p.id === id && p.projectId === projectId);
      if (at >= 0) rows.splice(at, 1);
      return Promise.resolve(ok(undefined));
    },
  };
}
