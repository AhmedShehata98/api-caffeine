import { beforeEach, describe, expect, it, vi } from "vitest";

import type { McpTool, McpToolCall } from "../../../lib/ipc/mcp";
import { ok } from "../../../lib/ipc/result";
import { useConnections } from "./connections";
import { useToolWork } from "./toolWork";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);

const tool: McpTool = {
  name: "echo",
  title: null,
  description: null,
  inputSchema: { type: "object" },
  outputSchema: null,
  annotations: null,
};

const reply = (text: string): McpToolCall => ({
  resultType: "complete",
  content: [{ type: "text", text }],
  isError: false,
  hasStructuredContent: false,
  notice: null,
  rawText: "{}",
  structuredText: null,
  outputCheck: null,
});

function connect(token: number) {
  useConnections.setState({ connections: { s1: { token, busy: false, phase: "connected" } } });
}

beforeEach(() => {
  core.invoke.mockReset();
  useToolWork.setState({ work: {} });
  connect(1);
});

describe("tool work", () => {
  it("keeps the draft and the result of the current connection", async () => {
    core.invoke.mockResolvedValue(reply("hi"));
    useToolWork.getState().setDraft("s1", 1, { tool: "echo", text: '{"a":1}', raw: false });
    await useToolWork.getState().call("s1", 1, tool, true);
    const work = useToolWork.getState().work["s1"]!;
    expect(core.invoke).toHaveBeenCalledWith("mcp_call_tool", {
      serverId: "s1",
      name: "echo",
      arguments: '{"a":1}',
      schema: tool.inputSchema,
      outputSchema: null,
    });
    expect(work.running).toBe(false);
    expect(work.outcome).toEqual(ok(reply("hi")));
  });

  it("sends no schema for the raw path", async () => {
    core.invoke.mockResolvedValue(reply("hi"));
    await useToolWork.getState().call("s1", 1, tool, false);
    expect(core.invoke.mock.calls[0]![1]).toMatchObject({ schema: null });
  });

  it("drops an answer that arrives after the connection ended", async () => {
    let finish: (value: McpToolCall) => void = () => {};
    core.invoke.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const pending = useToolWork.getState().call("s1", 1, tool, true);
    connect(2);
    finish(reply("late"));
    await pending;
    expect(useToolWork.getState().work["s1"]?.outcome ?? null).toBeNull();
  });

  it("lets the last call win", async () => {
    const finishers: ((value: McpToolCall) => void)[] = [];
    core.invoke.mockImplementation(() => new Promise((resolve) => finishers.push(resolve)));
    const first = useToolWork.getState().call("s1", 1, tool, true);
    const second = useToolWork.getState().call("s1", 1, tool, true);
    finishers[1]!(reply("second"));
    await second;
    finishers[0]!(reply("first"));
    await first;
    const outcome = useToolWork.getState().work["s1"]!.outcome;
    expect(outcome?.ok && outcome.value.content).toEqual([{ type: "text", text: "second" }]);
  });

  it("ignores a draft for a connection that is no longer open", () => {
    useToolWork.getState().setDraft("s1", 7, { tool: "echo", text: "{}", raw: true });
    expect(useToolWork.getState().work["s1"]).toBeUndefined();
  });

  it("clears the result and ignores a call still running", async () => {
    let finish: (value: McpToolCall) => void = () => {};
    core.invoke.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const pending = useToolWork.getState().call("s1", 1, tool, true);
    useToolWork.getState().clearResult("s1", 1);
    finish(reply("late"));
    await pending;
    const work = useToolWork.getState().work["s1"]!;
    expect(work.outcome).toBeNull();
    expect(work.running).toBe(false);
  });
});
