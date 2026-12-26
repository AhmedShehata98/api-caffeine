import type { Collection } from "../../collections/collections";
import type { HttpRequestDraft, SavedRequest } from "../../requests/requests";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import type { Pipeline } from "./models";
import type { PipelineRepository } from "./repository";

export interface Snapshot {
  pipeline: Pipeline;
  requests: Record<string, HttpRequestDraft>;
}

export interface ProjectSources {
  pipelines: PipelineRepository;
  collections: { list: (projectId: string) => Promise<Result<Collection[]>> };
  requests: {
    /** `requestId` narrows the query to one request. */
    listByCollections: (collectionIds: string[], requestId?: string) => Promise<Result<SavedRequest[]>>;
  };
}

/** Rechecks project access before each pipeline request. Port of `PipelineProjectAccess`. */
export class PipelineProjectAccess {
  constructor(private readonly sources: ProjectSources) {}

  async snapshot(
    pipeline: Pipeline,
    options: { requireCurrentRevision?: boolean; requestId?: string } = {},
  ): Promise<Result<Snapshot>> {
    const listed = await this.sources.pipelines.list(pipeline.projectId, pipeline.id);
    if (!listed.ok) return listed;
    const current = listed.value.find((p) => p.id === pipeline.id && p.projectId === pipeline.projectId);
    if (!current) return fail({ kind: "validation", message: "Pipeline is missing or inaccessible." });
    if (options.requireCurrentRevision && current.revision !== pipeline.revision) {
      return fail({ kind: "storage", message: "Pipeline changed. Reload before running." });
    }

    const collections = await this.sources.collections.list(pipeline.projectId);
    if (!collections.ok) return collections;
    const ids = new Set(collections.value.filter((c) => c.projectId === pipeline.projectId).map((c) => c.id));
    if (ids.size === 0) return ok({ pipeline: current, requests: {} });
    const requests = await this.sources.requests.listByCollections([...ids], options.requestId);
    if (!requests.ok) return requests;
    return ok({
      pipeline: current,
      requests: Object.fromEntries(requests.value.filter((r) => ids.has(r.collectionId)).map((r) => [r.id, r.draft])),
    });
  }

  async authorize(pipeline: Pipeline, requestId: string): Promise<Result<void>> {
    const snapshot = await this.snapshot(pipeline, { requestId });
    if (!snapshot.ok) return snapshot;
    if (!Object.hasOwn(snapshot.value.requests, requestId)) {
      return fail({ kind: "validation", message: "Request is missing or inaccessible." });
    }
    return ok(undefined);
  }
}
