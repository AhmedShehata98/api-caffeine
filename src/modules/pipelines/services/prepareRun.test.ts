import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { clearDialogs, useDialogs } from "../../../components/dialog/dialogs";
import { useToasts } from "../../../components/toast/toast";
import { FakeEnvironmentWorld } from "../../../test/fakeEnvironments";
import { clearEnvironmentSelection, selectEnvironment } from "../../environments/environments";
import { setEnvironmentBackendForTests } from "../../environments/services/instance";
import type { Pipeline } from "./models";
import { prepareRun } from "./prepareRun";

const pipeline: Pipeline = { id: "p", projectId: "pr", name: "P", formatVersion: 1, revision: 1, definition: { steps: [] } };
const environment = (id: string, isProduction: boolean) => ({ id, projectId: "pr", name: id, isProduction, version: 1, variables: [] });

/** Waits for the production question and answers it. */
async function answer(yes: boolean): Promise<void> {
  await expect.poll(() => useDialogs.getState().queue.length).toBe(1);
  const question = useDialogs.getState().queue[0];
  if (question?.kind !== "confirm") throw new Error("expected a confirmation");
  question.resolve(yes);
}

describe("prepareRun", () => {
  beforeEach(() => {
    const world = new FakeEnvironmentWorld([environment("dev", false), environment("live", true)]);
    setEnvironmentBackendForTests(world.repository, world.secrets);
  });

  afterEach(() => {
    setEnvironmentBackendForTests(undefined);
    clearEnvironmentSelection();
    clearDialogs();
    useToasts.setState({ toasts: [] });
  });

  it("runs without an environment or in an ordinary one without asking", async () => {
    expect(await prepareRun(pipeline)).toEqual({ environmentId: null, productionConfirmed: false });
    selectEnvironment("pr", "dev");
    expect(await prepareRun(pipeline)).toEqual({ environmentId: "dev", productionConfirmed: false });
    expect(useDialogs.getState().queue).toEqual([]);
  });

  it("stops when the selected environment is gone", async () => {
    selectEnvironment("pr", "deleted");
    expect(await prepareRun(pipeline)).toBeNull();
    expect(useToasts.getState().toasts.map((t) => t.message)).toEqual(["Environment is missing or inaccessible."]);
  });

  it.each([
    [true, { environmentId: "live", productionConfirmed: true }],
    [false, null],
  ])("asks before a production run (%s)", async (yes, expected) => {
    selectEnvironment("pr", "live");
    const prepared = prepareRun(pipeline);
    await answer(yes);
    expect(await prepared).toEqual(expected);
  });
});
