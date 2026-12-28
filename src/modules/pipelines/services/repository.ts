import type { Result } from "../../../lib/ipc/result";
import type { Pipeline } from "./models";

/** Port of `PipelineRepository`. */
export interface PipelineRepository {
  list: (projectId: string, pipelineId?: string) => Promise<Result<Pipeline[]>>;
  /** Without a definition the database stores an empty one. */
  create: (input: { projectId: string; name: string; definition?: unknown }) => Promise<Result<Pipeline>>;
  /** Fails when the row changed since `pipeline.revision`. */
  save: (input: { pipeline: Pipeline; name: string; definition: unknown }) => Promise<Result<Pipeline>>;
  delete: (projectId: string, id: string) => Promise<Result<void>>;
}
