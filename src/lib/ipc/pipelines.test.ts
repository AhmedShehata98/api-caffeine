import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RunEvent } from "./bindings/pipeline";
import { runPipeline, type RunInput } from "./pipelines";

const ipc = vi.hoisted(() => ({
  invoke: vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(),
  channels: [] as { onmessage: (event: unknown) => void }[],
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: ipc.invoke,
  Channel: class {
    onmessage: (event: unknown) => void = () => undefined;
    constructor() {
      ipc.channels.push(this);
    }
  },
}));

const input: RunInput = {
  pipelineId: "p",
  formatVersion: 1,
  definition: {},
  requestDrafts: {},
  environment: {},
  secretEnvironmentKeys: [],
  defaultTimeoutMs: 1000,
};

const emit = (event: RunEvent) => ipc.channels.at(-1)?.onmessage(event);
const calls = (command: string) => ipc.invoke.mock.calls.filter(([c]) => c === command).map(([, args]) => args);

/** `run_pipeline` stays open until the returned function is called. */
function openRun(): () => void {
  let finish: (() => void) | undefined;
  ipc.invoke.mockImplementation((command) =>
    command === "run_pipeline"
      ? new Promise((resolve) => {
          finish = () => resolve({ status: "passed", steps: [] });
        })
      : Promise.resolve(undefined),
  );
  return () => finish?.();
}

beforeEach(() => {
  ipc.invoke.mockReset();
  ipc.channels.length = 0;
});

describe("runPipeline", () => {
  it("answers authorization questions, refusing when the check fails", async () => {
    const finish = openRun();
    const authorize = vi.fn((id: string) => (id === "bad" ? Promise.reject(new Error("offline")) : Promise.resolve(true)));
    const running = runPipeline(input, { authorize, signal: new AbortController().signal });
    emit({ type: "authorize", requestId: "a", callId: 1 });
    emit({ type: "authorize", requestId: "bad", callId: 2 });
    await vi.waitFor(() =>
      expect(calls("answer_pipeline_authorization")).toEqual([
        { runId: "p", callId: 1, allowed: true },
        { runId: "p", callId: 2, allowed: false },
      ]),
    );
    finish();
    expect(await running).toEqual({ ok: true, value: { status: "passed", steps: [] } });
  });

  it("cancels the run in Rust", async () => {
    const finish = openRun();
    const stop = new AbortController();
    const running = runPipeline(input, { authorize: () => Promise.resolve(true), signal: stop.signal });
    stop.abort();
    expect(calls("cancel_pipeline")).toEqual([{ runId: "p" }]);
    finish();
    await running;
  });

  it("does not start when already cancelled", async () => {
    const result = await runPipeline(input, { authorize: () => Promise.resolve(true), signal: AbortSignal.abort() });
    expect(result.ok).toBe(false);
    expect(ipc.invoke).not.toHaveBeenCalled();
  });
});
