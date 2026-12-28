import type { Result } from "../../../lib/ipc/result";
import { forgetResults } from "../store/runs";
import { putPipeline, refreshPipelines } from "./cache";
import { getPipelineService } from "./instance";
import type { Pipeline } from "./models";

export interface NewPipeline {
  name: string;
  /** Null for a blank pipeline. */
  collectionId: string | null;
  requestIds: string[];
}

/** Pipeline writes, each followed by the cache update it needs. */
export const pipelineController = {
  async create(projectId: string, input: NewPipeline): Promise<Result<Pipeline>> {
    const service = getPipelineService();
    const result =
      input.collectionId === null
        ? await service.create(projectId, input.name)
        : await service.createFromCollection({
            projectId,
            name: input.name,
            collectionId: input.collectionId,
            requestIds: input.requestIds,
          });
    if (result.ok) refreshPipelines(projectId);
    return result;
  },

  async rename(pipeline: Pipeline, name: string): Promise<Result<Pipeline>> {
    const result = await getPipelineService().rename(pipeline, name);
    if (result.ok) {
      forgetResults(pipeline.id);
      refreshPipelines(pipeline.projectId);
    }
    return result;
  },

  async duplicate(pipeline: Pipeline, existing: Pipeline[]): Promise<Result<Pipeline>> {
    const result = await getPipelineService().duplicate(pipeline, existing);
    if (result.ok) refreshPipelines(pipeline.projectId);
    return result;
  },

  /** A refused delete reloads the list too: the pipeline may have changed or gone. */
  async delete(pipeline: Pipeline): Promise<Result<void>> {
    const result = await getPipelineService().delete(pipeline);
    refreshPipelines(pipeline.projectId);
    if (result.ok) forgetResults(pipeline.id);
    return result;
  },

  /** Shows what was saved, or reloads after a refusal. */
  async apply(pipeline: Pipeline, change: Promise<Result<Pipeline>>): Promise<Result<Pipeline>> {
    const result = await change;
    if (result.ok) putPipeline(result.value);
    else refreshPipelines(pipeline.projectId);
    return result;
  },

  addStep(pipeline: Pipeline, request: { id: string; name: string }): Promise<Result<Pipeline>> {
    return pipelineController.apply(pipeline, getPipelineService().addStep(pipeline, request));
  },
};
