import { beforeEach, describe, expect, it, vi } from "vitest";

import { storageFailure } from "../../../lib/failure";
import { fail, ok } from "../../../lib/ipc/result";
import { queryClient } from "../../../lib/query";
import { pipelineController } from "./controller";
import type { Pipeline } from "./models";

const service = vi.hoisted(() => ({ delete: vi.fn() }));
vi.mock("./instance", () => ({ getPipelineService: () => service }));

const key = ["pipelines", "pr"];
const pipeline: Pipeline = { id: "p", projectId: "pr", name: "P", formatVersion: 1, revision: 1, definition: { steps: [] } };
const stale = () => queryClient.getQueryState(key)?.isInvalidated;

describe("pipelineController", () => {
  beforeEach(() => {
    queryClient.clear();
    queryClient.setQueryData(key, [pipeline]);
  });

  it("shows a saved change at once and reloads the list", async () => {
    const saved = { ...pipeline, revision: 2 };
    await pipelineController.apply(pipeline, Promise.resolve(ok(saved)));
    expect(queryClient.getQueryData(key)).toEqual([saved]);
    expect(stale()).toBe(true);
  });

  it("keeps the list but reloads it after a refused change", async () => {
    const refused = await pipelineController.apply(pipeline, Promise.resolve(fail(storageFailure("changed"))));
    expect(refused.ok).toBe(false);
    expect(queryClient.getQueryData(key)).toEqual([pipeline]);
    expect(stale()).toBe(true);
  });

  it.each([ok(undefined), fail(storageFailure("gone"))])("reloads the list after a delete, refused or not", async (reply) => {
    service.delete.mockResolvedValue(reply);
    expect(await pipelineController.delete(pipeline)).toBe(reply);
    expect(stale()).toBe(true);
  });
});
