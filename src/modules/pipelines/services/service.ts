import { duplicateDefinition, editDefinition, type StepEdit } from "../../../lib/ipc/pipelines";
import { storageFailure, validationFailure } from "../../../lib/failure";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import { nextCopyName, validateName } from "../../../lib/names";
import { newStepId, stepsOf, type Pipeline } from "./models";
import { PipelineProjectAccess, type ProjectSources } from "./projectAccess";
import type { PipelineRepository } from "./repository";

const label = "Pipeline name";

export interface CreationSources {
  collections: ProjectSources["collections"];
  requests: ProjectSources["requests"];
}

/** Pipeline and step changes. Port of `PipelinesNotifier`, `PipelineCreation` and `PipelineStepEditor`. */
export class PipelineService {
  constructor(
    private readonly repository: PipelineRepository,
    private readonly sources: CreationSources,
    private readonly copyDefinition = duplicateDefinition,
    private readonly changeDefinition = editDefinition,
  ) {}

  /** Applies one step change and saves it, unless someone else saved first. */
  async edit(pipeline: Pipeline, change: StepEdit): Promise<Result<Pipeline>> {
    const next = await this.changeDefinition(pipeline.formatVersion, pipeline.definition, change);
    if (!next.ok) return next;
    return this.repository.save({ pipeline, name: pipeline.name, definition: next.value });
  }

  save(pipeline: Pipeline, definition: unknown): Promise<Result<Pipeline>> {
    return this.repository.save({ pipeline, name: pipeline.name, definition });
  }

  /** The definition with one step changed, not saved yet. */
  change(pipeline: Pipeline, change: StepEdit) {
    return this.changeDefinition(pipeline.formatVersion, pipeline.definition, change);
  }

  async addStep(pipeline: Pipeline, request: { id: string; name: string }): Promise<Result<Pipeline>> {
    const allowed = await this.authorize(pipeline, request.id);
    if (!allowed.ok) return allowed;
    return this.edit(pipeline, { kind: "add", stepId: newStepId(), name: request.name, requestId: request.id });
  }

  async replaceRequest(pipeline: Pipeline, stepId: string, requestId: string): Promise<Result<Pipeline>> {
    const allowed = await this.authorize(pipeline, requestId);
    if (!allowed.ok) return allowed;
    return this.edit(pipeline, { kind: "replaceRequest", stepId, requestId });
  }

  /** The body override is written for one body type, so the request must still have it. */
  async setBodyOverride(
    pipeline: Pipeline,
    step: { id: string; requestId: string },
    bodyType: string,
    item: unknown,
  ): Promise<Result<Pipeline>> {
    const access = new PipelineProjectAccess({ pipelines: this.repository, ...this.sources });
    const found = await access.snapshot(pipeline, { requireCurrentRevision: true });
    if (!found.ok) return found;
    if (found.value.requests[step.requestId]?.body.type !== bodyType) {
      return fail(
        storageFailure("The saved request changed or is inaccessible. Close this dialog and try again."),
      );
    }
    return this.edit(pipeline, { kind: "setOverride", stepId: step.id, item });
  }

  renameStep(pipeline: Pipeline, stepId: string, name: string): Promise<Result<Pipeline>> {
    const valid = validateName(name, "Step name");
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.edit(pipeline, { kind: "rename", stepId, name: valid.name });
  }

  /** Blank text goes back to the default timeout. */
  setTimeout(pipeline: Pipeline, stepId: string, text: string): Promise<Result<Pipeline>> {
    const input = text.trim();
    if (input !== "" && !/^[+-]?\d+$/.test(input)) {
      return Promise.resolve(fail(validationFailure("Enter a whole number of milliseconds.")));
    }
    return this.edit(pipeline, { kind: "setTimeout", stepId, timeoutMs: input === "" ? null : Number(input) });
  }

  duplicateStep(pipeline: Pipeline, stepId: string): Promise<Result<Pipeline>> {
    const steps = stepsOf(pipeline) ?? [];
    const source = steps.find((step) => step.id === stepId);
    if (!source) return Promise.resolve(fail(validationFailure("Step could not be duplicated.")));
    const name = nextCopyName(
      source.name,
      steps.map((step) => step.name),
    );
    return this.edit(pipeline, { kind: "duplicate", stepId, newId: newStepId(), name });
  }

  private authorize(pipeline: Pipeline, requestId: string) {
    const access = new PipelineProjectAccess({ pipelines: this.repository, ...this.sources });
    return access.authorize(pipeline, requestId);
  }

  list(projectId: string) {
    return this.repository.list(projectId);
  }

  create(projectId: string, name: string): Promise<Result<Pipeline>> {
    const valid = validateName(name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    return this.repository.create({ projectId, name: valid.name });
  }

  /** One step per request, in the given order. */
  async createFromCollection(input: {
    projectId: string;
    name: string;
    collectionId: string;
    requestIds: string[];
  }): Promise<Result<Pipeline>> {
    const { projectId, collectionId, requestIds } = input;
    const valid = validateName(input.name, label);
    if (valid.failure) return fail(valid.failure);
    if (requestIds.length === 0) return fail(validationFailure("Select at least one request."));
    if (new Set(requestIds).size !== requestIds.length) {
      return fail(validationFailure("Duplicate requests are not supported during collection creation."));
    }
    const collections = await this.sources.collections.list(projectId);
    if (!collections.ok) return collections;
    if (!collections.value.some((c) => c.id === collectionId && c.projectId === projectId)) {
      return fail(validationFailure("Collection is missing or inaccessible."));
    }
    const listed = await this.sources.requests.listByCollections([collectionId]);
    if (!listed.ok) return listed;
    const available = new Map(listed.value.filter((r) => r.collectionId === collectionId).map((r) => [r.id, r]));
    const steps = [];
    for (const requestId of requestIds) {
      const request = available.get(requestId);
      if (!request) return fail(validationFailure("A selected request is missing or inaccessible."));
      steps.push({
        id: newStepId(),
        name: request.name,
        requestId,
        kind: "http_request",
        enabled: true,
        overrides: [],
        assertions: [],
      });
    }
    return this.repository.create({ projectId, name: valid.name, definition: { steps } });
  }

  rename(pipeline: Pipeline, name: string): Promise<Result<Pipeline>> {
    const valid = validateName(name, label);
    if (valid.failure) return Promise.resolve(fail(valid.failure));
    if (valid.name === pipeline.name) return Promise.resolve(ok(pipeline));
    return this.repository.save({ pipeline, name: valid.name, definition: pipeline.definition });
  }

  async duplicate(pipeline: Pipeline, existing: Pipeline[]): Promise<Result<Pipeline>> {
    const steps = stepsOf(pipeline);
    if (!steps) return fail(validationFailure("Pipeline definition cannot be duplicated."));
    const copy = await this.copyDefinition(
      pipeline.formatVersion,
      pipeline.definition,
      steps.map(() => newStepId()),
    );
    if (!copy.ok) return copy;
    return this.repository.create({
      projectId: pipeline.projectId,
      name: nextCopyName(
        pipeline.name,
        existing.map((p) => p.name),
      ),
      definition: copy.value,
    });
  }

  delete(pipeline: Pipeline): Promise<Result<void>> {
    return this.repository.delete(pipeline.projectId, pipeline.id);
  }
}
