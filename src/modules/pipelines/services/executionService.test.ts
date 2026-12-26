import { describe, expect, it, vi } from "vitest";

import type { RunInput, RunOptions } from "../../../lib/ipc/pipelines";
import { fail, ok } from "../../../lib/ipc/result";
import type { Environment } from "../../environments/environments";
import { emptyDraft } from "../../requests/services/models";
import { memoryPipelines } from "../../../test/fakePipelines";
import type { SavedRequest } from "../../requests/requests";
import { PipelineExecutionService, type RunRequest } from "./executionService";
import type { Pipeline } from "./models";
import { PipelineProjectAccess, type ProjectSources } from "./projectAccess";

const pipeline: Pipeline = { id: "p", projectId: "pr", name: "P", formatVersion: 1, revision: 2, definition: { steps: [] } };

const saved = (id: string, collectionId: string): SavedRequest => ({
  id,
  collectionId,
  name: id,
  draft: { ...emptyDraft(), url: id },
  position: 0,
  version: 1,
});

const variable = (key: string, value: string, extra: Partial<Environment["variables"][number]> = {}) => ({
  id: key,
  key,
  value,
  secret: false,
  enabled: true,
  missingOnDevice: false,
  ...extra,
});

const environment: Environment = {
  id: "e",
  projectId: "pr",
  name: "E",
  isProduction: true,
  version: 1,
  variables: [
    variable(" host ", "h"),
    variable("token", "t", { secret: true }),
    variable("gone", "", { secret: true, missingOnDevice: true }),
    variable("off", "x", { enabled: false }),
  ],
};

function setup(current: Pipeline = pipeline) {
  const sources: ProjectSources = {
    pipelines: { ...memoryPipelines(), list: () => Promise.resolve(ok([current])) },
    collections: { list: () => Promise.resolve(ok([{ id: "c", projectId: "pr", name: "C", position: 0, version: 1 }])) },
    requests: {
      listByCollections: vi.fn((_ids: string[], requestId?: string) =>
        Promise.resolve(ok([saved("a", "c"), saved("other", "x")].filter((r) => requestId === undefined || r.id === requestId))),
      ),
    },
  };
  const execute = vi.fn((_input: RunInput, _options: RunOptions) => Promise.resolve(ok({ status: "passed" as const, steps: [] })));
  const service = new PipelineExecutionService(
    new PipelineProjectAccess(sources),
    { list: () => Promise.resolve(ok([environment])) },
    execute,
  );
  return { service, execute, sources };
}

const request = (extra: Partial<RunRequest> = {}): RunRequest => ({
  pipeline,
  environmentId: "e",
  productionConfirmed: true,
  defaultTimeoutMs: 30_000,
  signal: new AbortController().signal,
  ...extra,
});

describe("PipelineExecutionService", () => {
  it("hands Rust the committed requests, resolved variables and secret names", async () => {
    const { service, execute } = setup();
    expect((await service.run(request())).ok).toBe(true);
    expect(execute.mock.calls[0]?.[0]).toEqual({
      pipelineId: "p",
      formatVersion: 1,
      definition: { steps: [] },
      requestDrafts: { a: { ...emptyDraft(), url: "a" } },
      environment: { host: "h", token: "t" },
      secretEnvironmentKeys: ["token"],
      defaultTimeoutMs: 30_000,
    });
  });

  it("allows a step only while its request is still in the project", async () => {
    const { service, execute, sources } = setup();
    await service.run(request());
    const authorize = execute.mock.calls[0]?.[1].authorize;
    expect(await authorize?.("a")).toBe(true);
    expect(sources.requests.listByCollections).toHaveBeenLastCalledWith(["c"], "a");
    expect(await authorize?.("other")).toBe(false);
    sources.pipelines.list = () => Promise.resolve(fail({ kind: "network", message: "Offline" }));
    expect(await authorize?.("a")).toBe(false);
  });

  it.each([
    [request(), { ...pipeline, revision: 3 }, "Pipeline changed. Reload before running."],
    [request({ environmentId: "nope" }), pipeline, "Environment is missing or inaccessible."],
    [request({ productionConfirmed: false }), pipeline, "Confirm the production environment before running."],
    [request({ signal: AbortSignal.abort() }), pipeline, "Pipeline cancelled."],
  ])("does not run: %#", async (input, current, message) => {
    const { service, execute } = setup(current);
    expect(await service.run(input)).toMatchObject({ ok: false, failure: { message } });
    expect(execute).not.toHaveBeenCalled();
  });
});
