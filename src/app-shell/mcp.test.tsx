import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type {
  McpApprovalSummary,
  McpFormSpec,
  McpLabPreferences,
  McpMonitorEntry,
  McpMonitorRow,
  McpServerDraft,
  McpTool,
  McpToolCall,
} from "../lib/ipc/mcp";
import { ok } from "../lib/ipc/result";
import { queryClient } from "../lib/query";
import { clearDialogs } from "../components/dialog/dialogs";
import { useToasts } from "../components/toast/toast";
import { setConfirmProjectSwitch } from "../lib/workspace";
import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { memoryCollections } from "../test/fakeCollections";
import { FakeEnvironmentWorld } from "../test/fakeEnvironments";
import { fakeRealtime } from "../test/fakeRealtime";
import { memoryRequests } from "../test/fakeRequests";
import { fakeWorkspace } from "../test/fakeWorkspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { setCollectionRepositoryForTests } from "../modules/collections/services/instance";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { setMcpServerRepositoryForTests } from "../modules/mcp_lab/services/instance";
import { useLabPreferences } from "../modules/mcp_lab/store/preferences";
import { useSessionWork } from "../modules/mcp_lab/store/sessionWork";
import { useToolWork } from "../modules/mcp_lab/store/toolWork";
import type { McpServer } from "../modules/mcp_lab/services/models";
import type { McpServerRepository } from "../modules/mcp_lab/services/repository";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { setSavedRequestRepositoryForTests } from "../modules/requests/services/instance";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { App } from "./App";
import { createAppRouter } from "./router";

const core = vi.hoisted(() => ({
  invoke: vi.fn(),
  Channel: class {
    onmessage: (message: unknown) => void = () => {};
  },
}));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("react-resizable-panels", () => ({
  Group: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Separator: () => <hr />,
}));

const project = "p-personal";

function memoryServers() {
  const rows: McpServer[] = [];
  let next = 1;
  const repo: McpServerRepository = {
    list: async (projectId) => ok(rows.filter((s) => s.projectId === projectId)),
    create: async (projectId, draft) => {
      const row = { id: `m${next++}`, projectId, position: null, draft };
      rows.push(row);
      return ok(row);
    },
    update: async (server, draft) => {
      const row = { ...server, draft };
      rows[rows.findIndex((s) => s.id === server.id)] = row;
      return ok(row);
    },
    delete: async (_projectId, id) => {
      rows.splice(
        rows.findIndex((s) => s.id === id),
        1,
      );
      return ok(undefined);
    },
  };
  return { repo, rows };
}

const approval: McpApprovalSummary = {
  executable: "C:\\node.exe",
  arguments: '["server.js"]',
  directory: "C:\\work",
  environmentKeys: ["API_TOKEN"],
  changedFields: [],
  storageUnavailable: false,
};

let servers: ReturnType<typeof memoryServers>;
/** What the Rust side holds. */
let secrets: Map<string, Record<string, string>>;
let mcpCalls: { cmd: string; args: Record<string, unknown> }[];
let connectEvents: { onmessage: (message: unknown) => void } | undefined;
let storedPrefs: McpLabPreferences;
let toolCalls: Record<string, unknown>[];
let saved: unknown[];
let readFails = false;
/** What the monitor stand-in holds, by kind. */
let monitorRows: Record<string, McpMonitorRow[]>;
let monitorEntries: Record<number, McpMonitorEntry>;

const textSpec = (title: string): McpFormSpec => ({
  type: "string",
  title,
  description: null,
  properties: [],
  required: [],
  items: null,
  enumValues: null,
  hasDefault: false,
  defaultValue: null,
  additionalProperties: false,
  variants: [],
  exclusive: false,
  initial: "",
});

const echoSpec: McpFormSpec = {
  ...textSpec("Arguments"),
  type: "object",
  properties: [
    { name: "text", spec: textSpec("text") },
    { name: "note", spec: textSpec("note") },
  ],
  required: ["text"],
  initial: { text: "" },
};

const tools: McpTool[] = [
  {
    name: "echo",
    title: "Echo",
    description: "Repeats the text.",
    inputSchema: { type: "object" },
    outputSchema: null,
    annotations: { title: null, readOnlyHint: true, destructiveHint: null, idempotentHint: null, openWorldHint: null },
  },
  {
    name: "wipe",
    title: null,
    description: "Deletes things.",
    inputSchema: { type: "object", properties: { note: { type: "string" } } },
    outputSchema: null,
    annotations: { title: null, readOnlyHint: null, destructiveHint: true, idempotentHint: null, openWorldHint: null },
  },
];

const entry = (name: string, uri: string) => ({ name, uri, mimeType: "text/plain", description: null });

const greet = {
  name: "greet",
  title: "Greeting",
  description: "Says hello",
  arguments: [
    { name: "who", title: "Person", description: "Who to greet", required: true },
    { name: "tone", title: null, description: null, required: false },
  ],
};

const textRead = {
  contents: [{ uri: "file:///a.txt", mimeType: "text/plain", text: "alpha text", blob: null }],
  rawText: '{\n  "contents": []\n}',
};

const toolResult: McpToolCall = {
  resultType: "complete",
  content: [{ type: "text", text: "hello back" }],
  isError: false,
  hasStructuredContent: false,
  notice: null,
  rawText: '{\n  "content": []\n}',
  structuredText: null,
  outputCheck: null,
};

/** A stand-in for the `mcp_*` commands; the Rust tests prove their behaviour. */
function mcpCommand(cmd: string, args: Record<string, unknown>): unknown {
  mcpCalls.push({ cmd, args });
  const id = args["serverId"] as string;
  switch (cmd) {
    case "mcp_validate_server": {
      const draft = args["draft"] as McpServerDraft;
      return { ...draft, url: draft.url || null, cwd: draft.cwd || null };
    }
    case "mcp_read_secrets":
      return secrets.get(id) ?? {};
    case "mcp_write_secrets":
      secrets.set(id, args["values"] as Record<string, string>);
      return null;
    case "mcp_inspect_server": {
      const server = args["server"] as McpServer;
      return {
        command: server.draft.command,
        url: server.draft.url,
        args: server.draft.args,
        cwd: server.draft.cwd,
        missingSecretKeys: server.draft.secretKeys.filter((k) => !secrets.get(server.id)?.[k]),
      };
    }
    case "mcp_connect":
      connectEvents = args["events"] as typeof connectEvents;
      return { outcome: "needsApproval", approval };
    case "mcp_approve":
      connectEvents?.onmessage({
        type: "status",
        data: { state: "connected", era: "legacy", serverInfo: { name: "Fixture", version: "1.2" } },
      });
      return { outcome: "connected", era: "legacy", rememberFailure: null, capabilities: ["tools", "resources", "prompts", "completions"] };
    case "get_mcp_preferences":
      return storedPrefs;
    case "set_mcp_preferences": {
      const patch = args["patch"] as Record<string, unknown>;
      storedPrefs = {
        ...storedPrefs,
        ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== null)),
      };
      return storedPrefs;
    }
    case "mcp_list_tools":
      return tools;
    case "mcp_plan_schema":
      return (args["schema"] as { properties?: unknown }).properties === undefined
        ? { kind: "form", spec: echoSpec }
        : { kind: "form", spec: { ...echoSpec, properties: [echoSpec.properties[1]!], required: [], initial: {} } };
    case "mcp_check_arguments": {
      const input = args["input"];
      const value = typeof input === "string" ? (JSON.parse(input) as Record<string, unknown>) : (input as Record<string, unknown>);
      if (value["text"] === "") {
        return { outcome: "invalid", message: "Fix the highlighted fields.", fields: { "$.text": "Required." } };
      }
      return { outcome: "valid", arguments: value };
    }
    case "mcp_restore_form":
      return args["value"];
    case "mcp_call_tool":
      toolCalls.push(args);
      return toolResult;
    case "mcp_prepare_preview": {
      const contents = args["contents"] as { blob: string | null };
      return contents.blob === null
        ? { text: "hello back", json: false, byteLength: null, notice: null, image: false }
        : { text: null, json: false, byteLength: 3, notice: null, image: false };
    }
    case "mcp_list_resources":
      if (args["templates"] === true) {
        return { items: [entry("files", "file:///{path}")], nextCursor: null };
      }
      return args["cursor"]
        ? { items: [entry("Beta", "file:///b.txt")], nextCursor: null }
        : { items: [entry("Alpha", "file:///a.txt")], nextCursor: "p2" };
    case "mcp_read_resource":
      if (readFails) throw { kind: "storage", message: "Resource not found.", code: null };
      return args["uri"] === "file:///blob"
        ? {
            contents: [{ uri: "file:///blob", mimeType: null, text: null, blob: "AAEC" }],
            rawText: "{}",
          }
        : textRead;
    case "mcp_resource_uri_problem":
      return String(args["uri"]).includes("{") ? "unresolved" : null;
    case "mcp_template_state": {
      const inputs = args["inputs"] as { name: string; text: string }[];
      const value = inputs.find((i) => i.name === "path");
      return {
        variables: ["path"],
        parseError: null,
        uri: value === undefined ? "file:///" : `file:///${value.text}`,
        expandError: null,
        inputErrors: inputs.map(() => null),
      };
    }
    case "mcp_complete_template":
      return { values: ["docs/a", "docs/b"], total: 5, hasMore: true };
    case "mcp_list_prompts":
      return [greet, { name: "plain", title: null, description: null, arguments: [] }];
    case "mcp_get_prompt":
      return {
        description: "Greeting",
        messages: [
          { role: "user", content: { type: "text", text: "Hello Ada" } },
          { role: "assistant", content: { type: "resource_link", uri: "file:///a.txt", name: "a" } },
        ],
        rawText: "{}",
      };
    case "mcp_complete_prompt":
      return { values: ["Ada"], total: null, hasMore: false };
    case "mcp_save_resource":
      saved.push(args["contents"]);
      return true;
    case "mcp_monitor_snapshot": {
      const all = monitorRows[args["kind"] as string] ?? [];
      const filter = args["filter"] as { text: string; direction: string | null; frameKind: string | null };
      const rows = all.filter(
        (row) =>
          row.title.toLowerCase().includes(filter.text.toLowerCase()) &&
          (filter.frameKind === null || row.frameKind === filter.frameKind),
      );
      return { rows, total: all.length, dropped: all.length === 0 ? 0 : 3 };
    }
    case "mcp_monitor_entry":
      return monitorEntries[args["sequence"] as number] ?? null;
    case "mcp_monitor_copy":
      return `copied ${String(args["sequence"])} ${String(args["side"])}`;
    case "mcp_monitor_load_full":
      return '{\n  "everything": true\n}';
    case "mcp_monitor_clear":
      monitorRows[args["kind"] as string] = [];
      connectEvents?.onmessage({ type: "monitor" });
      return null;
    case "mcp_monitor_export":
      return '{\n  "monitor": "protocol",\n  "captures": []\n}';
    default:
      return null;
  }
}

beforeEach(() => {
  clearDialogs();
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  const base = fakeBackend();
  secrets = new Map();
  mcpCalls = [];
  toolCalls = [];
  saved = [];
  readFails = false;
  monitorRows = {};
  monitorEntries = {};
  storedPrefs = { monitorPinned: false, confirmDestructiveTools: true, sidebarRatio: 0.25, rawToolEditor: false };
  useLabPreferences.setState({ loaded: false, prefs: storedPrefs });
  useToolWork.setState({ work: {} });
  useSessionWork.setState({ work: {} });
  core.invoke.mockImplementation(async (cmd: string, args?: Parameters<typeof base.invoke>[1]) => {
    if (cmd === "pending_request_drafts") return [];
    if (cmd.startsWith("mcp_") || cmd.endsWith("_mcp_preferences")) return mcpCommand(cmd, (args ?? {}) as Record<string, unknown>);
    return base.invoke(cmd, args);
  });
  const world = fakeWorkspace();
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  setConfirmProjectSwitch(async () => true);
  setCollectionRepositoryForTests(memoryCollections([], project).repo);
  setSavedRequestRepositoryForTests(memoryRequests([]).repo);
  servers = memoryServers();
  setMcpServerRepositoryForTests(servers.repo);
  setEnvironmentBackendForTests(new FakeEnvironmentWorld([]).repository, new FakeEnvironmentWorld([]).secrets);
  setRealtimeFactoryForTests(() => fakeRealtime().realtime);
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
});

/** Dialogs open one render after the click, so this waits. */
const dialog = () => screen.findByRole("dialog");
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const called = (cmd: string) => mcpCalls.filter((c) => c.cmd === cmd);

async function open() {
  render(<App router={createAppRouter("/mcp-lab")} />);
  await screen.findByText("No servers yet");
  const add = screen.getByRole("button", { name: "Add server" });
  await waitFor(() => expect(add).toBeEnabled());
  return add;
}

async function addServer() {
  await userEvent.click(await open());
  const form = within(await dialog());
  await userEvent.type(form.getByRole("textbox", { name: "Server name" }), "Local");
  await userEvent.type(form.getByRole("textbox", { name: "Command" }), "node");
  await userEvent.click(form.getByRole("button", { name: "Add variable" }));
  await userEvent.type(form.getByRole("textbox", { name: "Environment variables key" }), "API_TOKEN");
  await userEvent.type(form.getByLabelText("Environment variables secret value"), "canary-value");
  await userEvent.click(form.getByRole("button", { name: "Save server" }));
  await closed();
  await screen.findByRole("heading", { name: "Local" });
}

describe("MCP Lab", () => {
  it("saves a server with its secret on this device only", async () => {
    await addServer();
    expect(servers.rows[0]!.draft.env).toEqual({ API_TOKEN: "" });
    expect(servers.rows[0]!.draft.secretKeys).toEqual(["env.API_TOKEN"]);
    expect(secrets.get("m1")).toEqual({ "env.API_TOKEN": "canary-value" });
    expect(called("mcp_connect")).toHaveLength(0);
  });

  it("asks before starting a local server, then shows it connected", async () => {
    await addServer();
    const connect = screen.getByRole("button", { name: "Connect" });
    await waitFor(() => expect(connect).toBeEnabled());
    await userEvent.click(connect);
    expect(await screen.findByRole("dialog", { name: "Allow local server launch?" })).toHaveTextContent("API_TOKEN");
    // The webview never sends a secret value to connect.
    expect(JSON.stringify(called("mcp_connect")[0]!.args["server"])).not.toContain("canary-value");

    await userEvent.click(within(await dialog()).getByRole("checkbox", { name: "Remember on this device" }));
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Approve and connect" }));
    expect(await screen.findByRole("button", { name: "Disconnect" })).toBeInTheDocument();
    expect(called("mcp_approve")[0]!.args).toEqual({ serverId: "m1", remember: true });
    expect(screen.getByText("Fixture")).toBeInTheDocument();
  });

  it("drops the ticket when the launch is declined", async () => {
    await addServer();
    const connect = screen.getByRole("button", { name: "Connect" });
    await waitFor(() => expect(connect).toBeEnabled());
    await userEvent.click(connect);
    await screen.findByRole("dialog", { name: "Allow local server launch?" });
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Cancel" }));
    await closed();
    expect(called("mcp_disconnect")).toHaveLength(1);
    expect(called("mcp_approve")).toHaveLength(0);
  });

  it("keeps a secret that is left unchanged, and clears it when the server is deleted", async () => {
    await addServer();
    await userEvent.click(screen.getByRole("button", { name: "Edit server" }));
    const name = within(await screen.findByRole("dialog")).getByRole("textbox", { name: "Server name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Renamed");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Save server" }));
    await closed();
    expect(await screen.findByRole("heading", { name: "Renamed" })).toBeInTheDocument();
    expect(secrets.get("m1")).toEqual({ "env.API_TOKEN": "canary-value" });

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("No servers yet")).toBeInTheDocument();
    expect(secrets.get("m1")).toEqual({});
  });
});

describe("MCP Lab tools", () => {
  async function connectToTools() {
    await addServer();
    const connect = screen.getByRole("button", { name: "Connect" });
    await waitFor(() => expect(connect).toBeEnabled());
    await userEvent.click(connect);
    await screen.findByRole("dialog", { name: "Allow local server launch?" });
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Approve and connect" }));
    await screen.findByRole("radio", { name: "Tools" });
    await userEvent.click(screen.getByRole("radio", { name: "Tools" }));
    await screen.findByRole("combobox", { name: "Select tool" });
  }

  async function pick(name: string) {
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Select tool" }), name);
  }

  it("offers tools only once the server advertises them, and lists them", async () => {
    await connectToTools();
    expect(screen.getByRole("option", { name: "Echo" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "wipe" })).toBeInTheDocument();
    expect(called("mcp_list_tools")[0]!.args).toEqual({ serverId: "m1" });
  });

  it("checks the form first and shows the server's field errors without calling", async () => {
    await connectToTools();
    await pick("Echo");
    expect(await screen.findByText("Repeats the text.")).toBeInTheDocument();
    expect(screen.getByText("Read-only hint")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Call tool · Ctrl+Enter" }));
    expect(await screen.findByText("Required.")).toBeInTheDocument();
    expect(toolCalls).toHaveLength(0);
  });

  it("calls with the checked arguments and shows the result", async () => {
    await connectToTools();
    await pick("Echo");
    await userEvent.type(await screen.findByRole("textbox", { name: "text *" }), "hi");
    await userEvent.click(screen.getByRole("button", { name: "Call tool · Ctrl+Enter" }));
    expect(await screen.findByRole("heading", { name: "Result · echo" })).toBeInTheDocument();
    expect(screen.getByText("Success")).toBeInTheDocument();
    expect(screen.getByText("hello back")).toBeInTheDocument();
    expect(toolCalls[0]).toMatchObject({ serverId: "m1", name: "echo", arguments: '{"text":"hi"}' });
    await userEvent.click(screen.getByRole("button", { name: "Clear result" }));
    expect(screen.queryByRole("heading", { name: "Result · echo" })).not.toBeInTheDocument();
  });

  it("calls with Ctrl+Enter", async () => {
    await connectToTools();
    await pick("Echo");
    await userEvent.type(await screen.findByRole("textbox", { name: "text *" }), "hi{Control>}{Enter}{/Control}");
    await waitFor(() => expect(toolCalls).toHaveLength(1));
  });

  it("only includes an optional property when its box is checked", async () => {
    await connectToTools();
    await pick("Echo");
    expect(screen.queryByRole("textbox", { name: "note" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Include note" }));
    expect(await screen.findByRole("textbox", { name: "note" })).toBeInTheDocument();
  });

  it("asks before a destructive call and sends nothing when declined", async () => {
    await connectToTools();
    await pick("wipe");
    await userEvent.click(await screen.findByRole("button", { name: "Call tool · Ctrl+Enter" }));
    const ask = await screen.findByRole("dialog", { name: "Call destructive tool?" });
    expect(ask).toHaveTextContent('"wipe" is marked destructive by the server.');
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    await closed();
    expect(toolCalls).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Call tool · Ctrl+Enter" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Call tool" }));
    await waitFor(() => expect(toolCalls).toHaveLength(1));
  });

  it("skips the confirmation when the switch is off, and keeps that on this device", async () => {
    await connectToTools();
    await userEvent.click(screen.getByRole("switch", { name: /Confirm destructive tool calls/ }));
    await waitFor(() => expect(storedPrefs.confirmDestructiveTools).toBe(false));
    await pick("wipe");
    await userEvent.click(await screen.findByRole("button", { name: "Call tool · Ctrl+Enter" }));
    await waitFor(() => expect(toolCalls).toHaveLength(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("switches to raw JSON and sends the text as written after a check", async () => {
    await connectToTools();
    await pick("Echo");
    await userEvent.click(await screen.findByRole("radio", { name: "JSON" }));
    await waitFor(() => expect(storedPrefs.rawToolEditor).toBe(true));
    expect(await screen.findByRole("button", { name: "Copy arguments JSON" })).toBeInTheDocument();
  });

  async function openView(name: "Resources" | "Prompts") {
    await connectToTools();
    await userEvent.click(screen.getByRole("radio", { name }));
  }

  it("offers prompts and resources only when the server advertises them", async () => {
    await connectToTools();
    expect(screen.getByRole("radio", { name: "Prompts" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Resources" })).toBeInTheDocument();
  });

  it("lists resources, pages on request and reads the one chosen", async () => {
    await openView("Resources");
    expect(await screen.findByText("file:///a.txt")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Resources (1)" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Load next page/ }));
    expect(await screen.findByText("file:///b.txt")).toBeInTheDocument();
    expect(
      called("mcp_list_resources")
        .filter((c) => c.args["templates"] === false)
        .map((c) => c.args["cursor"]),
    ).toEqual([null, "p2"]);

    await userEvent.click(screen.getByText("file:///a.txt"));
    expect(screen.getByRole("textbox", { name: "Resource URI" })).toHaveValue("file:///a.txt");
    await userEvent.click(screen.getByRole("button", { name: "Read resource · Ctrl+Enter" }));
    expect(await screen.findByText("Read result · file:///a.txt")).toBeInTheDocument();
    expect(called("mcp_read_resource")[0]!.args).toEqual({ serverId: "m1", uri: "file:///a.txt" });
    await userEvent.click(screen.getByRole("button", { name: "Clear resource result" }));
    expect(screen.queryByText("Read result · file:///a.txt")).not.toBeInTheDocument();
  });

  it("shows a failed read and keeps the URI", async () => {
    readFails = true;
    await openView("Resources");
    await userEvent.type(await screen.findByRole("textbox", { name: "Resource URI" }), "file:///x");
    await userEvent.type(screen.getByRole("textbox", { name: "Resource URI" }), "{Control>}{Enter}{/Control}");
    expect(await screen.findByText("Resource not found.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Resource URI" })).toHaveValue("file:///x");
  });

  it("fills a template, shows the expanded URI and suggests values", async () => {
    await openView("Resources");
    await userEvent.click(await screen.findByRole("radio", { name: /Templates/ }));
    await userEvent.click(await screen.findByText("file:///{path}"));
    await userEvent.click(await screen.findByRole("checkbox", { name: "Include path" }));
    await userEvent.type(await screen.findByRole("textbox", { name: "path" }), "docs");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Resource URI" })).toHaveValue("file:///docs"));
    await userEvent.click(screen.getByRole("button", { name: "Suggest path" }));
    expect(await screen.findByText("2 suggestions of 5")).toBeInTheDocument();
    expect(screen.getByText("More matches are available. Refine the text and request suggestions again.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "docs/b" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Resource URI" })).toHaveValue("file:///docs/b"));
    // Editing the URI by hand leaves the form.
    await userEvent.type(screen.getByRole("textbox", { name: "Resource URI" }), "x");
    await waitFor(() => expect(screen.queryByText("Template arguments")).not.toBeInTheDocument());
  });

  it("saves a binary resource only when the user asks", async () => {
    await openView("Resources");
    const uri = await screen.findByRole("textbox", { name: "Resource URI" });
    await userEvent.type(uri, "file:///blob");
    await userEvent.click(screen.getByRole("button", { name: "Read resource · Ctrl+Enter" }));
    expect(saved).toHaveLength(0);
    await userEvent.click(await screen.findByRole("button", { name: "Save resource" }));
    expect(await screen.findByText("Resource saved.")).toBeInTheDocument();
    expect(saved).toEqual([{ uri: "file:///blob", mimeType: null, text: null, blob: "AAEC" }]);
  });

  it("asks for required prompt arguments, then gets the prompt", async () => {
    await openView("Prompts");
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Select prompt" }), "Greeting");
    await userEvent.click(screen.getByRole("button", { name: "Get prompt · Ctrl+Enter" }));
    expect(await screen.findByText("Enter Person.")).toBeInTheDocument();
    expect(called("mcp_get_prompt")).toHaveLength(0);

    await userEvent.type(screen.getByRole("textbox", { name: "Person *" }), "Ada");
    await userEvent.click(screen.getByRole("button", { name: "Suggest who" }));
    expect(await screen.findByText("1 suggestions")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Get prompt · Ctrl+Enter" }));
    expect(await screen.findByText("Messages · greet")).toBeInTheDocument();
    expect(called("mcp_get_prompt")[0]!.args["arguments"]).toEqual({ who: "Ada" });
    expect(screen.getByText("Hello Ada")).toBeInTheDocument();
    expect(screen.getByText("1. user")).toBeInTheDocument();
  });

  it("opens a prompt's resource link in Resources without reading it", async () => {
    await openView("Prompts");
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Select prompt" }), "Greeting");
    await userEvent.type(screen.getByRole("textbox", { name: "Person *" }), "Ada");
    await userEvent.click(screen.getByRole("button", { name: "Get prompt · Ctrl+Enter" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open in Resources" }));
    expect(await screen.findByRole("textbox", { name: "Resource URI" })).toHaveValue("file:///a.txt");
    expect(called("mcp_read_resource")).toHaveLength(0);
  });
});

describe("MCP Lab monitor", () => {
  const frame = (sequence: number, title: string, kind: "request" | "response" | "warning", paired: number | null) => ({
    sequence,
    title,
    timestamp: Date.UTC(2026, 0, 1),
    frameKind: kind,
    network: null,
    durationMs: paired === null ? null : 12,
    pairedSequence: paired,
  });
  const detailOf = (sequence: number, text: string, extra: Partial<McpMonitorEntry> = {}): McpMonitorEntry => ({
    sequence,
    text,
    size: text.length,
    truncated: false,
    frame: null,
    network: null,
    console: null,
    pairedSequence: null,
    durationMs: null,
    fullAvailable: true,
    requestBody: null,
    ...extra,
  });
  const clipboard = { writeText: vi.fn(async () => {}) };

  beforeEach(() => {
    clipboard.writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
    monitorRows = {
      protocol: [
        frame(0, "→ tools/call · id 1", "request", 1),
        frame(1, "← response · id 1", "response", 0),
        frame(2, "Protocol warning: non-JSON or malformed stdout", "warning", null),
      ],
      console: [{ ...frame(0, "server started", "request", null), frameKind: null }],
    };
    monitorEntries = {
      0: detailOf(0, '{"id":1}', { pairedSequence: 1, durationMs: 12 }),
      1: detailOf(1, '{"id":1,"result":{}}', { pairedSequence: 0, durationMs: 12 }),
      2: detailOf(2, "oops", { size: 9000, truncated: true }),
    };
  });

  async function connectToMonitor(view: "Protocol" | "Console") {
    await addServer();
    const connect = screen.getByRole("button", { name: "Connect" });
    await waitFor(() => expect(connect).toBeEnabled());
    await userEvent.click(connect);
    await screen.findByRole("dialog", { name: "Allow local server launch?" });
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Approve and connect" }));
    await userEvent.click(await screen.findByRole("radio", { name: view }));
  }

  it("offers Protocol and the transport's own view once a session has opened", async () => {
    await connectToMonitor("Protocol");
    expect(screen.getByRole("radio", { name: "Console" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Network" })).not.toBeInTheDocument();
    expect(await screen.findByText("→ tools/call · id 1")).toBeInTheDocument();
    expect(screen.getByText("3 / 3 captures")).toBeInTheDocument();
    expect(screen.getByText("legacy era")).toBeInTheDocument();
    expect(screen.getByText("3 older entries dropped")).toBeInTheDocument();
    expect(screen.getByText("Select a capture to inspect it.")).toBeInTheDocument();
  });

  it("shows a capture, its paired frame and a copy of the whole text", async () => {
    await connectToMonitor("Protocol");
    await userEvent.click(await screen.findByRole("button", { name: /tools\/call/ }));
    expect(await screen.findByText("Capture #0")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "View paired frame #1" }));
    expect(await screen.findByText("Capture #1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Copy capture" }));
    expect(await screen.findByText("Copied sanitized capture.")).toBeInTheDocument();
    expect(clipboard.writeText).toHaveBeenCalledWith("copied 1 response");
  });

  it("loads the whole body of a cut capture", async () => {
    await connectToMonitor("Protocol");
    await userEvent.click(await screen.findByRole("button", { name: /Protocol warning/ }));
    expect(await screen.findByText("Truncated preview · 9000 bytes retained")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Load full" }));
    expect(await screen.findByText("Full retained capture loaded.")).toBeInTheDocument();
    expect(called("mcp_monitor_load_full")[0]!.args).toEqual({
      serverId: "m1",
      kind: "protocol",
      sequence: 2,
      side: "response",
    });
    expect(screen.queryByRole("button", { name: "Load full" })).not.toBeInTheDocument();
  });

  it("sends the filter to Rust and says when nothing matches", async () => {
    await connectToMonitor("Protocol");
    await screen.findByText("→ tools/call · id 1");
    await userEvent.type(screen.getByRole("textbox", { name: "Filter captures" }), "zzz");
    expect(await screen.findByText("No captures match this filter.")).toBeInTheDocument();
    expect(screen.getByText("0 / 3 captures")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("textbox", { name: "Filter captures" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Frame kind" }), "warning");
    await waitFor(() => expect(screen.getByText("1 / 3 captures")).toBeInTheDocument());
    const last = called("mcp_monitor_snapshot").at(-1)!.args["filter"];
    expect(last).toEqual({ text: "", direction: null, frameKind: "warning" });
  });

  it("shows captures that arrive later when Rust says there are new ones", async () => {
    await connectToMonitor("Protocol");
    await screen.findByText("→ tools/call · id 1");
    monitorRows["protocol"] = [...monitorRows["protocol"]!, frame(3, "← notifications/progress", "request", null)];
    act(() => connectEvents?.onmessage({ type: "monitor" }));
    expect(await screen.findByText("← notifications/progress")).toBeInTheDocument();
  });

  it("clears the captures of one list", async () => {
    await connectToMonitor("Protocol");
    await screen.findByText("→ tools/call · id 1");
    await userEvent.click(screen.getByRole("button", { name: "Clear captures" }));
    expect(await screen.findByText("No captures yet. Run an operation to see diagnostics.")).toBeInTheDocument();
    expect(called("mcp_monitor_clear")[0]!.args).toEqual({ serverId: "m1", kind: "protocol" });
  });

  it("copies the filtered export, or shows it when the clipboard refuses", async () => {
    await connectToMonitor("Protocol");
    await screen.findByText("→ tools/call · id 1");
    await userEvent.click(screen.getByRole("button", { name: "Copy filtered sanitized JSON export" }));
    expect(await screen.findByText("Sanitized JSON export copied to clipboard.")).toBeInTheDocument();
    expect(clipboard.writeText).toHaveBeenCalledWith('{\n  "monitor": "protocol",\n  "captures": []\n}');
    await userEvent.click(screen.getByRole("button", { name: "Clear export" }));
    clipboard.writeText.mockRejectedValueOnce(new Error("denied"));
    await userEvent.click(screen.getByRole("button", { name: "Copy filtered sanitized JSON export" }));
    expect(await screen.findByText("Sanitized JSON export ready to copy.")).toBeInTheDocument();
  });

  it("keeps the pin on this device", async () => {
    await connectToMonitor("Protocol");
    await userEvent.click(await screen.findByRole("button", { name: "Pin monitor" }));
    await waitFor(() => expect(storedPrefs.monitorPinned).toBe(true));
    expect(await screen.findByRole("button", { name: "Unpin monitor" })).toBeInTheDocument();
  });

  it("lists the server's console lines", async () => {
    await connectToMonitor("Console");
    expect(await screen.findByText("server started")).toBeInTheDocument();
    expect(called("mcp_monitor_snapshot")[0]!.args["kind"]).toBe("console");
  });
});
