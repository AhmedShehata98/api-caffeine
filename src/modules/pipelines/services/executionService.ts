import type { Environment } from "../../environments/environments";
import { environmentValues } from "../../environments/environments";
import type { RunInput, RunOptions, RunResult, StepResult } from "../../../lib/ipc/pipelines";
import { fail, type Result } from "../../../lib/ipc/result";
import type { Pipeline } from "./models";
import type { PipelineProjectAccess } from "./projectAccess";

export interface RunRequest {
  pipeline: Pipeline;
  environmentId: string | null;
  productionConfirmed: boolean;
  defaultTimeoutMs: number;
  signal: AbortSignal;
  onStep?: ((result: StepResult) => void) | undefined;
}

const cancelled = () => fail({ kind: "network", message: "Pipeline cancelled." });

/** `null` when the run is cancelled before `operation` answers. */
async function unlessCancelled<T>(operation: Promise<T>, signal: AbortSignal): Promise<T | null> {
  if (signal.aborted) return null;
  let stop: (() => void) | undefined;
  const aborted = new Promise<null>((resolve) => {
    stop = () => resolve(null);
    signal.addEventListener("abort", stop);
  });
  try {
    return await Promise.race([operation, aborted]);
  } finally {
    if (stop) signal.removeEventListener("abort", stop);
  }
}

/** Loads committed project data, then hands a snapshot to Rust. Port of `PipelineExecutionService`. */
export class PipelineExecutionService {
  constructor(
    private readonly access: PipelineProjectAccess,
    private readonly environments: { list: (projectId: string) => Promise<Result<Environment[]>> },
    private readonly execute: (input: RunInput, options: RunOptions) => Promise<Result<RunResult>>,
  ) {}

  async run(request: RunRequest): Promise<Result<RunResult>> {
    const { pipeline, signal } = request;
    const snapshot = await unlessCancelled(this.access.snapshot(pipeline, { requireCurrentRevision: true }), signal);
    if (!snapshot) return cancelled();
    if (!snapshot.ok) return snapshot;
    const committed = snapshot.value;

    let environment: Environment | undefined;
    if (request.environmentId !== null) {
      const listed = await unlessCancelled(this.environments.list(pipeline.projectId), signal);
      if (!listed) return cancelled();
      if (!listed.ok) return listed;
      environment = listed.value.find(
        (e) => e.id === request.environmentId && e.projectId === committed.pipeline.projectId,
      );
      if (!environment) return fail({ kind: "validation", message: "Environment is missing or inaccessible." });
      if (environment.isProduction && !request.productionConfirmed) {
        return fail({ kind: "validation", message: "Confirm the production environment before running." });
      }
    }
    if (signal.aborted) return cancelled();

    const secretKeys = (environment?.variables ?? [])
      .filter((v) => v.enabled && v.secret && !v.missingOnDevice && v.key.trim() !== "")
      .map((v) => v.key.trim());
    return this.execute(
      {
        pipelineId: committed.pipeline.id,
        formatVersion: committed.pipeline.formatVersion,
        definition: committed.pipeline.definition,
        requestDrafts: committed.requests,
        environment: environment ? Object.fromEntries(environmentValues(environment)) : {},
        secretEnvironmentKeys: [...new Set(secretKeys)],
        defaultTimeoutMs: request.defaultTimeoutMs,
      },
      {
        signal,
        onStep: request.onStep,
        authorize: async (requestId) => (await this.access.authorize(committed.pipeline, requestId)).ok,
      },
    );
  }
}
