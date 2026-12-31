import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearDialogs } from "../components/dialog/dialogs";
import { useToasts } from "../components/toast/toast";
import { ok } from "../lib/ipc/result";
import { queryClient } from "../lib/query";
import { openInStreaming, setConfirmProjectSwitch } from "../lib/workspace";
import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { memoryCollections } from "../test/fakeCollections";
import { FakeEnvironmentWorld } from "../test/fakeEnvironments";
import { fakeRealtime } from "../test/fakeRealtime";
import { memoryRequests } from "../test/fakeRequests";
import { FakeStreamWorld } from "../test/fakeStreamConnections";
import { fakeWorkspace } from "../test/fakeWorkspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { setCollectionRepositoryForTests } from "../modules/collections/services/instance";
import { selectEnvironment } from "../modules/environments/environments";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { setSavedRequestRepositoryForTests } from "../modules/requests/services/instance";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { setStreamConnectionRepositoryForTests } from "../modules/streaming/services/instance";
import { discardStreamWork } from "../modules/streaming/services/discard";
import { unsavedStreamCount, useStreamDrafts } from "../modules/streaming/store/drafts";
import { useStreamView } from "../modules/streaming/store/view";
import { emptyDraft } from "../modules/requests/requests";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { App } from "./App";
import { createAppRouter } from "./router";
import { confirmLeavingProject } from "./unsavedWork";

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

let world: FakeStreamWorld;
let workspace: ReturnType<typeof fakeWorkspace>;
let calls: string[];
let scopes: unknown[];
let auth: ReturnType<typeof fakeAuthRepository>;
/** The channel of the last Connect, to play what Rust would send. */
let events: { onmessage: (message: unknown) => void };
let connectArgs: Record<string, unknown>;
let rows: Record<string, unknown>[];
/** What the send bar handed to Rust. */
let sent: unknown[];
let closes: unknown[];

beforeEach(() => {
  clearDialogs();
  discardStreamWork();
  useStreamView.setState({ protocol: "sse", lastIds: {}, composers: {} });
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  world = new FakeStreamWorld();
  calls = [];
  scopes = [];
  rows = [];
  sent = [];
  closes = [];
  const base = fakeBackend();
  core.invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd.startsWith("stream_")) calls.push(cmd);
    const id = args?.["connectionId"] as string;
    switch (cmd) {
      case "pending_request_drafts":
        return [];
      case "stream_read_secrets":
        return world.device.get(id) ?? {};
      case "stream_write_secrets":
        world.device.set(id, args?.["values"] as Record<string, string>);
        return null;
      case "stream_set_scope":
        scopes.push(args);
        return null;
      case "stream_suggest_fields":
        return [{ path: "$.n", sample: "1" }];
      case "stream_disconnect":
      case "stream_set_mapping":
      case "stream_forget":
      case "stream_close":
        closes.push(args?.["code"]);
        return null;
      case "stream_drop":
      case "stream_join":
        return null;
      case "stream_send":
        sent.push(args?.["payload"]);
        return null;
      case "stream_connect":
        events = args?.["events"] as typeof events;
        connectArgs = args!;
        return 1;
      case "stream_rows":
        return { rows: rows.filter((r) => (r["sequence"] as number) > (args?.["after"] as number)), first: 1, head: rows.length };
      case "stream_message":
        return new TextEncoder().encode("event: delta\ndata: {}").buffer;
      case "stream_check":
        return (args!["checks"] as { id: string }[]).map(({ id }) => ({ id, state: "passed", note: "Fine" }));
      case "stream_search":
        return [2];
      case "parse_curl_command":
        return {
          name: "",
          skipped: ["--compressed"],
          requests: [
            {
              name: "",
              draft: {
                method: "POST",
                url: "https://api.test/v1/chat",
                headers: [{ id: "h1", key: "Accept", value: "text/event-stream", enabled: true }],
                params: [],
                body: { type: "json", text: '{"stream":true}', fields: [] },
                auth: { type: "bearer", token: "typed-canary", username: "", password: "", key: "", value: "", addTo: "header" },
              },
            },
          ],
        };
      default:
        return base.invoke(cmd, args as Parameters<typeof base.invoke>[1]);
    }
  });
  workspace = fakeWorkspace();
  auth = fakeAuthRepository();
  setAuthRepositoryForTests(auth.repo);
  setOrganizationRepositoryForTests(workspace.organizations);
  setProjectRepositoryForTests(workspace.projects);
  setTeamRepositoryForTests(workspace.teams);
  setAuditRepositoryForTests(workspace.audit);
  setConfirmProjectSwitch(async () => true);
  setCollectionRepositoryForTests(memoryCollections([], "p-personal").repo);
  setSavedRequestRepositoryForTests(memoryRequests([]).repo);
  setStreamConnectionRepositoryForTests(world.repository);
  setEnvironmentBackendForTests(new FakeEnvironmentWorld([]).repository, new FakeEnvironmentWorld([]).secrets);
  setRealtimeFactoryForTests(() => fakeRealtime().realtime);
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
});

const dialog = async () => within(await screen.findByRole("dialog"));
const address = () => screen.getByRole("textbox", { name: "Address or cURL command" });

async function openHome() {
  render(<App router={createAppRouter("/streaming")} />);
  await screen.findByRole("heading", { name: "Read a stream" });
  await screen.findByRole("heading", { name: "Your connections" });
}

/** Pastes into the address field and opens what it recognised. */
async function openPasted(text: string) {
  await userEvent.click(address());
  await userEvent.paste(text);
  const button = screen.getByRole("button", { name: "Open" });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  await screen.findByRole("heading", { name: "Ready when you are" });
}

async function save() {
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await userEvent.click((await dialog()).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(world.rows).toHaveLength(1));
}

async function violations() {
  // jsdom draws nothing, so contrast is checked in contrast.test.ts.
  const rules = { "color-contrast": { enabled: false }, region: { enabled: false } };
  const result = await axe.run(document.body, { rules });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`);
}

const send = (message: unknown) => act(async () => events.onmessage(message));
const status = (value: unknown, participant = 0) =>
  send({ type: "status", session: 1, participant, status: value });
const row = (sequence: number, event: string | null, extract: string) => ({
  sequence,
  atMs: sequence * 100,
  direction: "received",
  kind: "message",
  event,
  eventId: null,
  retryMs: null,
  size: extract.length,
  extract,
  item: null as unknown,
});

async function connectPasted() {
  await openHome();
  await openPasted("https://api.test/events");
  await userEvent.click(screen.getByRole("button", { name: "Connect" }));
  await waitFor(() => expect(calls).toContain("stream_connect"));
}

const handshake = { status: 200, headers: [], url: "https://api.test/events", durationMs: 5 };

describe("Streaming", () => {
  it("shows every message once live, with types, search and details", async () => {
    await connectPasted();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(connectArgs["secretNames"]).toEqual([]);

    rows = [row(1, "delta", "first words"), row(2, null, "plain message")];
    await status({ state: "live", handshake });
    await send({ type: "tick", session: 1, head: 2, sent: 0, received: 2 });
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeInTheDocument();
    // Flow comes first, with what was sent above it.
    expect(await screen.findByRole("button", { name: /From server, delta first words/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Raw" }));
    expect(await screen.findByText("first words")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "delta 1" })).toBeInTheDocument();
    expect(screen.getByText("2 received · 0 sent")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "delta 1" }));
    expect(screen.queryByText("plain message")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "All 2" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Search messages" }), "plain");
    await waitFor(() => expect(screen.queryByText("first words")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("option", { name: /plain message/ }));
    expect(await screen.findByRole("region", { name: "Message details" })).toBeInTheDocument();

    await status({ state: "closed", by: "server" });
    expect(screen.getByRole("button", { name: "Connect again" })).toBeInTheDocument();
    expect(screen.getByText("plain message", { selector: "span" })).toBeInTheDocument();
  });

  it("shows each check, adds one and keeps it with the connection", async () => {
    await connectPasted();
    rows = [row(1, "delta", "first words")];
    await status({ state: "live", handshake });
    await send({ type: "tick", session: 1, head: 1, sent: 0, received: 1 });

    await userEvent.click(await screen.findByRole("tab", { name: /Checks\s*2\/2/ }));
    expect(screen.getByText("All checks pass")).toBeInTheDocument();
    expect(screen.getByText("First message within 2.0 s")).toBeInTheDocument();
    expect(await violations()).toEqual([]);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Add a check" }), "match");
    const value = screen.getByRole("textbox", { name: "Value" });
    await userEvent.clear(value);
    await userEvent.type(value, "done");
    expect(screen.getByText("$.type is done within 2.0 s")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Never silent for more than 5.0 s" }));
    expect(screen.queryByText("Never silent for more than 5.0 s")).not.toBeInTheDocument();

    await save();
    expect(world.rows[0]!["checks"]).toEqual([
      { id: "default-firstMessage", type: "firstMessage", withinMs: 2000 },
      expect.objectContaining({ type: "match", path: "$.type", equals: "done", withinMs: 2000 }),
    ]);
  });

  it("shows the answer, switches the preview and reads other fields of the kept messages", async () => {
    await connectPasted();
    const piece = (sequence: number, text: string, end: boolean) => ({
      ...row(sequence, null, text),
      item: { type: "answer", text, reasoning: "", usage: null, end },
    });
    rows = [piece(1, "Coffee ", false), piece(2, "helps.", false), row(3, "ping", "{}")];
    await status({ state: "live", handshake });
    await send({ type: "tick", session: 1, head: 3, sent: 0, received: 3 });
    const preview = within(screen.getByRole("region", { name: "Preview" }));
    expect(await preview.findByText("Coffee")).toBeInTheDocument();
    expect(preview.getByText("1 other message not shown")).toBeInTheDocument();
    expect(await violations()).toEqual([]);

    await status({ state: "closed", by: "server" });
    expect(preview.getByText(/Ended early/)).toBeInTheDocument();

    // Back to the start: nothing had arrived yet. Esc returns.
    screen.getByRole("slider", { name: "Moment shown" }).focus();
    await userEvent.keyboard("{Home}");
    expect(screen.getByRole("button", { name: "Back to live" })).toBeInTheDocument();
    expect(preview.getByText("Waiting for messages.")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(preview.getByText("Coffee")).toBeInTheDocument();

    await userEvent.click(preview.getByRole("radio", { name: "Live values" }));
    await waitFor(() => expect(calls).toContain("stream_set_mapping"));
    await userEvent.click(preview.getByRole("button", { name: "Fields" }));
    const panel = within(screen.getByRole("region", { name: "Fields" }));
    expect(panel.getByRole("combobox", { name: /Number paths/ })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Fields" })).not.toBeInTheDocument();
  });

  it("opens a request as a new connection and leaves the request alone", async () => {
    await openHome();
    const request = { ...emptyDraft(), method: "POST" as const, url: "https://api.test/chat" };
    const path = openInStreaming("p1", request);
    expect(path).toMatch(/^\/streaming\/sse\//);
    const id = path!.split("/").at(-1)!;
    const opened = useStreamDrafts.getState().open[id]!;
    expect(opened.draft.request).toEqual(request);
    expect(opened.draft.request).not.toBe(request);
    expect(unsavedStreamCount()).toBe(1);
  });

  it("says why it could not connect and what to do", async () => {
    await connectPasted();
    await status({
      state: "failed",
      problem: {
        reason: "unauthorized",
        message: "The server refused the request (401). Check Auth and the headers.",
        reply: { status: 401, headers: [], body: "no token" },
      },
    });
    expect(screen.getByRole("heading", { name: "The server answered 401 Unauthorized" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Auth" }));
    expect(screen.getByRole("button", { name: /^Auth/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("ends the connections in Rust when signing out", async () => {
    await connectPasted();
    await status({ state: "live", handshake });
    await act(async () => void auth.repo.signOut());
    await waitFor(() => expect(scopes.at(-1)).toEqual({ userId: null, projectId: null }));
  });

  it("asks before a live connection is closed by leaving", async () => {
    await connectPasted();
    await status({ state: "live", handshake });
    const answer = confirmLeavingProject();
    const box = await dialog();
    expect(box.getByText(/1 live connection will be closed/)).toBeInTheDocument();
    await userEvent.click(box.getByRole("button", { name: "Cancel" }));
    expect(await answer).toBe(false);
  });

  it("opens and connects a practice stream in one click, with nothing to lose on leaving", async () => {
    await openHome();
    await userEvent.click(screen.getByRole("button", { name: /^AI answer/ }));
    expect(await screen.findByRole("heading", { name: "Practice: AI answer" })).toBeInTheDocument();
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect((connectArgs["target"] as { kind: { request: { url: string } } }).kind.request.url).toBe("practice:ai");
    expect(unsavedStreamCount()).toBe(0);
  });

  it("shows each step to a peer, then the channels and the way they took", async () => {
    await openHome();
    await userEvent.click(screen.getByRole("button", { name: "WebRTC" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Echo peer/ }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    const { kind } = connectArgs["target"] as { kind: Record<string, unknown> };
    expect(kind).toMatchObject({ type: "webrtc", signaling: { type: "practice" } });

    const step = (state: string, note = "") => ({ state, ms: state === "done" ? 4 : null, note });
    const peer = (steps: unknown[], channels: unknown[]) => ({
      type: "peer",
      session: 1,
      peer: {
        steps,
        candidates: [],
        pairs: [{ local: "10.0.0.1:5", remote: "10.0.0.2:6", state: "inUse" }],
        offer: "v=0\r\na=ice-pwd:canary\r\n",
        answer: null,
        waiting: null,
        channels,
        rttMs: 1.5,
        bytesSent: 10,
        bytesReceived: 10,
      },
    });
    await send(peer([step("done"), step("active"), step("pending"), step("pending")], []));
    expect(await screen.findByRole("list", { name: "Way to the peer" })).toHaveTextContent("Network path");

    await status({ state: "live", handshake });
    const open = { label: "chat", open: true, ordered: true, maxRetransmits: null };
    await send(peer([step("done"), step("done"), step("done"), step("done")], [open]));
    await userEvent.type(await screen.findByRole("textbox", { name: "Message on chat" }), "hi{Enter}");
    await waitFor(() => expect(sent).toEqual([{ type: "text", text: "hi" }]));

    await userEvent.click(screen.getByRole("tab", { name: "Path" }));
    expect(screen.getByText("In use")).toBeInTheDocument();
    expect(screen.getByText(/No relay way/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("canary");
    expect(await violations()).toEqual([]);

    await userEvent.click(screen.getByRole("radio", { name: "Shared pad" }));
    expect(screen.getByRole("button", { name: /Draw for me/ })).toBeEnabled();
    expect(await violations()).toEqual([]);
  });

  it("cuts an event stream to see it resume, and asks the practice server to misbehave", async () => {
    await openHome();
    await userEvent.click(screen.getByRole("button", { name: /^Notifications/ }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    await status({ state: "live", handshake });

    await userEvent.click(await screen.findByRole("button", { name: "Test a failure" }));
    expect(await violations()).toEqual([]);
    await userEvent.click(screen.getByRole("menuitem", { name: /Skip an ID/ }));
    await waitFor(() => expect(calls).toContain("stream_fault"));
    await userEvent.click(screen.getByRole("button", { name: "Test a failure" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Drop and resume/ }));
    await waitFor(() => expect(calls).toContain("stream_drop"));

    rows = [["1", "a"], ["2", "b"], ["4", "c"]].map(([eventId, text], i) => ({ ...row(i + 1, "order", text!), eventId: eventId! }));
    await send({ type: "tick", session: 1, head: 3, sent: 0, received: 3 });
    expect(await screen.findByText("Lost: 3. No event repeated.")).toBeInTheDocument();
  });

  it("exports a session after saying that it holds the messages", async () => {
    await connectPasted();
    await status({ state: "live", handshake });
    await send({ type: "tick", session: 1, head: 1, sent: 0, received: 1 });

    await userEvent.click(screen.getByRole("button", { name: /^More for/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Export session…" }));
    expect((await dialog()).getByText(/full content of every message/)).toBeInTheDocument();
    expect(calls).not.toContain("stream_export");
    await userEvent.click((await dialog()).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(calls).toContain("stream_export"));
  });

  it("opens a pasted address without connecting, and saves it", async () => {
    await openHome();
    await openPasted("https://api.test/v1/events?room=1");
    expect(screen.getByRole("heading", { name: "api.test/v1/events" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ready when you are" })).toBeInTheDocument();
    expect(screen.getByText("Sends one GET request to https://api.test/v1/events?room=1")).toBeInTheDocument();
    expect(calls).not.toContain("stream_connect");
    expect(unsavedStreamCount()).toBe(1);

    await save();
    expect(world.rows[0]).toMatchObject({ name: "api.test/v1/events", protocol: "sse" });
    await waitFor(() => expect(unsavedStreamCount()).toBe(0));
  });

  it("keeps a typed token from a cURL command on this device", async () => {
    await openHome();
    await userEvent.click(address());
    await userEvent.paste("curl https://api.test/v1/chat -H 'Authorization: Bearer typed-canary' --compressed");
    expect(await screen.findByText("Left out: --compressed")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByRole("heading", { name: "Ready when you are" });

    await save();
    expect(JSON.stringify(world.rows)).not.toContain("typed-canary");
    const [id] = world.device.keys();
    expect(world.device.get(id!)).toEqual({ "auth.token": "typed-canary" });
  });

  it("returns to the open connection, and deletes it from the list", async () => {
    await openHome();
    await openPasted("https://api.test/events");
    await save();
    await userEvent.click(screen.getByRole("link", { name: "Collections" }));
    await userEvent.click(screen.getByRole("link", { name: "Streaming" }));
    await userEvent.click(await screen.findByRole("button", { name: "All connections" }));

    await userEvent.click(await screen.findByRole("button", { name: "Actions for api.test/events" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await userEvent.click((await dialog()).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Nothing saved in this project yet.")).toBeInTheDocument();
    expect(world.rows).toHaveLength(0);
  });

  it("has no accessibility violations on the home and a connection", async () => {
    await openHome();
    expect(await violations()).toEqual([]);
    await openPasted("https://api.test/events");
    for (const name of [/Params/, /Headers/, /Auth/, /Body/, /Options/]) {
      await userEvent.click(screen.getByRole("button", { name }));
    }
    expect(await violations()).toEqual([]);
  });

  it("lets a viewer open a connection but not save it", async () => {
    workspace.projects.roleOf = async () => ok("viewer");
    await openHome();
    await openPasted("https://api.test/events");
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
  });

  async function openSocketHome() {
    await openHome();
    await userEvent.click(screen.getByRole("button", { name: "WebSocket" }));
    await screen.findByRole("heading", { name: "Talk both ways" });
  }

  const socketStatus = { state: "live", handshake: { ...handshake, status: 101, subprotocol: "chat.v2" } };
  const frame = (sequence: number, direction: string, extract: string, more: object = {}) => ({
    ...row(sequence, null, extract),
    direction,
    format: "text",
    participant: 0,
    ...more,
  });
  const message = () => screen.getByRole("textbox", { name: "Message" });

  /** The composer of a WebSocket starts folded. */
  const unfold = async () => userEvent.click(await screen.findByRole("button", { name: "Send a raw message" }));

  async function connectSocket() {
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
  }

  it("sets up a WebSocket, offers its subprotocols and saves it", async () => {
    await openSocketHome();
    expect(screen.queryByRole("button", { name: /^AI answer/ })).not.toBeInTheDocument();
    await openPasted("wss://api.test/chat");
    expect(screen.getByText("Opens a WebSocket to wss://api.test/chat")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Body/ })).not.toBeInTheDocument();
    // There is no composer before connecting.
    expect(screen.queryByRole("button", { name: "Send a raw message" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /^Auth/ }));
    await userEvent.click(screen.getByRole("radio", { name: "Bearer token" }));
    await userEvent.click(screen.getByRole("button", { name: /^Headers/ }));
    expect(screen.getByText(/A web page cannot set headers on a WebSocket/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Options/ }));
    await userEvent.type(screen.getByRole("textbox", { name: "Subprotocols" }), "chat.v2, json");
    expect(screen.getByText("Offers chat.v2, json")).toBeInTheDocument();
    expect(await violations()).toEqual([]);

    await save();
    expect(world.rows[0]).toMatchObject({ protocol: "websocket", settings: { subprotocols: ["chat.v2", "json"] } });
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect(connectArgs["target"]).toMatchObject({ kind: { type: "webSocket", subprotocols: ["chat.v2", "json"] } });
  });

  it("sends text, JSON, hex and Base64, and shows both ways", async () => {
    await connectSocket();
    rows = [frame(1, "sent", "hello there"), frame(2, "received", "00 ff", { format: "binary" })];
    await status(socketStatus);
    await send({ type: "tick", session: 1, head: 2, sent: 1, received: 1 });
    expect(screen.getAllByText("Live · 101 · chat.v2")).not.toHaveLength(0);
    expect(await screen.findByRole("button", { name: /From you, message hello there/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /From server, binary 00 ff/ })).toBeInTheDocument();
    expect(await violations()).toEqual([]);

    await unfold();
    await userEvent.type(message(), "hi");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(sent).toEqual([{ type: "text", text: "hi" }]));
    // Sending with the keys must not also disconnect.
    expect(calls).not.toContain("stream_disconnect");

    await userEvent.click(screen.getByRole("radio", { name: "Hex" }));
    await userEvent.clear(message());
    await userEvent.type(message(), "0");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter pairs of hex digits");
    await userEvent.type(message(), "0 ff 07");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sent.at(-1)).toEqual({ type: "base64", data: "AP8H" }));

    await userEvent.click(screen.getByRole("radio", { name: "JSON" }));
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(screen.getByRole("alert")).toHaveTextContent("This is not valid JSON.");

    await userEvent.click(screen.getByRole("radio", { name: "Base64" }));
    await userEvent.clear(message());
    await userEvent.type(message(), "AP8H");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(sent).toHaveLength(3));
  });

  it("closes with a chosen code, or drops, and says how it ended", async () => {
    await connectSocket();
    await status(socketStatus);
    await unfold();
    const choose = async (name: RegExp) => {
      await userEvent.click(screen.getByRole("button", { name: "Ways to close" }));
      await userEvent.click(await screen.findByRole("menuitem", { name }));
    };
    await choose(/Close 1001, going away/);
    await waitFor(() => expect(calls).toContain("stream_close"));
    await choose(/Drop without closing/);
    await waitFor(() => expect(calls).toContain("stream_drop"));

    await choose(/Close with a code/);
    const box = await dialog();
    expect(box.getByText("private to the application")).toBeInTheDocument();
    await userEvent.type(box.getByRole("textbox", { name: "Reason" }), "done");
    await userEvent.click(box.getByRole("button", { name: "Close connection" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls.filter((c) => c === "stream_close")).toHaveLength(2);

    await status({ state: "closed", by: "server", code: 4000, reason: "done" });
    expect(screen.getAllByText("Closed by the server: 4000, private to the application · done")).not.toHaveLength(0);
    // With no message to look at, the traffic pane and its composer are gone.
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ways to close" })).not.toBeInTheDocument();
  });

  it("shows what a server answered when it refused the WebSocket", async () => {
    await connectSocket();
    await status({
      state: "failed",
      problem: {
        reason: "refused",
        message: "The server answered 403 instead of opening a WebSocket.",
        reply: { status: 403, headers: [{ name: "x-why", values: ["origin"] }], body: "origin not allowed" },
      },
    });
    expect(screen.getByRole("heading", { name: "The server refused to open a WebSocket" })).toBeInTheDocument();
    expect(screen.getByText(/origin not allowed/)).toHaveTextContent("x-why: origin");
  });

  it("returns to what was open under a tab, and opens its home from the tab", async () => {
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: "SSE" }));
    await screen.findByRole("heading", { name: "Read a stream" });
    await userEvent.click(screen.getByRole("button", { name: "WebSocket" }));
    await screen.findByRole("heading", { name: "Ready when you are" });
    await userEvent.click(screen.getByRole("button", { name: "WebSocket" }));
    await screen.findByRole("heading", { name: "Talk both ways" });
  });

  it("keeps messages with the connection, sends them on connect and with one click", async () => {
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: /^Messages/ }));
    await userEvent.click(screen.getByRole("button", { name: "Add message" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Text of Message 1" }), "join {{{{room}}");
    await userEvent.click(screen.getByRole("checkbox", { name: "Send Message 1 on connect" }));
    await userEvent.click(screen.getByRole("button", { name: /^Options/ }));
    const ping = screen.getByRole("spinbutton", { name: "Ping every (seconds)" });
    await userEvent.type(ping, "20", { initialSelectionStart: 0, initialSelectionEnd: 1 });
    const code = screen.getByRole("spinbutton", { name: "Close code of Disconnect" });
    await userEvent.type(code, "4001", { initialSelectionStart: 0, initialSelectionEnd: 4 });
    expect(await violations()).toEqual([]);

    await save();
    expect(world.rows[0]).toMatchObject({
      messages: [{ name: "Message 1", format: "text", text: "join {{room}}", onConnect: true }],
      settings: { pingSeconds: 20, closeCode: 4001, maxMessageMb: 16 },
    });

    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect(connectArgs["target"]).toMatchObject({
      kind: {
        onConnect: [{ type: "text", text: "join {{room}}" }],
        ping: { everyMs: 20_000, message: null },
        maxMessageBytes: 16 * 1024 * 1024,
      },
    });

    await status(socketStatus);
    await unfold();
    await userEvent.click(screen.getByRole("button", { name: "Saved messages" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Send Message 1" }));
    await waitFor(() => expect(sent).toEqual([{ type: "text", text: "join {{room}}" }]));

    await status({ ...socketStatus, unresponsive: true });
    expect(screen.getAllByText("Live · 101 · chat.v2 · not answering pings")).not.toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(closes).toEqual([4001]));
    expect(calls).not.toContain("stream_disconnect");
  });

  it("saves a message of the traffic with a name", async () => {
    await connectSocket();
    rows = [frame(1, "sent", "hello")];
    await status(socketStatus);
    await send({ type: "tick", session: 1, head: 1, sent: 1, received: 0 });
    await userEvent.click(await screen.findByRole("button", { name: /From you, message hello/ }));
    const button = await screen.findByRole("button", { name: "Save message" });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    const box = await dialog();
    await userEvent.clear(box.getByRole("textbox", { name: "Name" }));
    await userEvent.type(box.getByRole("textbox", { name: "Name" }), "Greeting");
    await userEvent.click(box.getByRole("button", { name: "Save" }));

    await unfold();
    await userEvent.click(screen.getByRole("button", { name: "Saved messages" }));
    expect(await screen.findByRole("menuitem", { name: "Send Greeting" })).toBeInTheDocument();
    // A message that is only sent by hand asks for no reconnect.
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Reconnect to apply" })).not.toBeInTheDocument();
  });

  it("opens a practice socket in one click, with its messages", async () => {
    await openSocketHome();
    await userEvent.click(screen.getByRole("button", { name: /^Live prices/ }));
    expect(await screen.findByRole("heading", { name: "Practice: Live prices" })).toBeInTheDocument();
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect(connectArgs["target"]).toMatchObject({
      kind: {
        type: "webSocket",
        request: { url: "practice:prices" },
        onConnect: [{ type: "text", text: '{"type":"subscribe"}' }],
      },
    });
    await status(socketStatus);
    await unfold();
    await userEvent.click(screen.getByRole("button", { name: "Saved messages" }));
    expect(await screen.findByRole("menuitem", { name: "Send Unsubscribe" })).toBeInTheDocument();
  });

  it("tests two participants side by side, each with its own values and way out", async () => {
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: /^Participants/ }));
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "Add participant" }));
    expect(screen.getByText("Four is the limit.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove User 4" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove User 3" }));
    for (const [at, name] of [[1, "Ali"], [2, "Sara"]] as const) {
      const box = screen.getByRole("textbox", { name: `Name of participant ${at}` });
      await userEvent.clear(box);
      await userEvent.type(box, name);
    }
    const ali = within(screen.getByRole("group", { name: "Ali" }));
    await userEvent.click(ali.getByRole("button", { name: /Add/ }));
    await userEvent.type(ali.getByRole("textbox", { name: "Key, row 1" }), "token");
    await userEvent.type(ali.getByLabelText("Value, token"), "ali-secret");
    expect(await violations()).toEqual([]);

    await save();
    expect(JSON.stringify(world.rows[0])).not.toContain("ali-secret");
    expect(world.rows[0]).toMatchObject({ settings: { participants: [{ name: "Ali" }, { name: "Sara" }] } });

    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect(connectArgs["target"]).toMatchObject({
      kind: {
        participants: [
          { name: "Ali", variables: { token: "ali-secret" }, secretNames: ["token"] },
          { name: "Sara", variables: {}, secretNames: [] },
        ],
      },
    });

    const own = { type: "chat", text: "hello from Sara", id: "a", sender: null };
    rows = [frame(1, "sent", "hello from Sara", { participant: 1, item: own })];
    await status(socketStatus, 0);
    await status(socketStatus, 1);
    await send({ type: "tick", session: 1, head: 1, sent: 1, received: 0 });
    expect(await screen.findByRole("button", { name: /From Sara, message hello from Sara/ })).toBeInTheDocument();

    const chatOf = (name: string) => within(screen.getByRole("region", { name: `Chat of ${name}` }));
    // Ali was connected and nothing has come to them yet.
    expect(chatOf("Sara").getByRole("list", { name: "Delivery" })).toHaveTextContent("Waiting for Ali");
    await status({ state: "closed", by: "user", code: 1000, reason: "" }, 1);
    expect(chatOf("Ali").getByRole("button", { name: "Disconnect Ali" })).toBeInTheDocument();
    expect(chatOf("Sara").getByText("Offline")).toBeInTheDocument();
    await userEvent.click(chatOf("Sara").getByRole("button", { name: "Connect Sara again" }));
    await waitFor(() => expect(calls).toContain("stream_join"));
    await unfold();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Send as" }), "Sara");
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Send as" }), "Ali");
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  it("tests a failure only while live, and asks first on production", async () => {
    const environments = new FakeEnvironmentWorld([]);
    environments.environments.push({ id: "e2", projectId: "p-personal", name: "Prod", isProduction: true, version: 1, variables: [] });
    setEnvironmentBackendForTests(environments.repository, environments.secrets);
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect(screen.queryByRole("button", { name: "Test a failure" })).not.toBeInTheDocument();

    await status(socketStatus, 0);
    await userEvent.click(await screen.findByRole("button", { name: "Test a failure" }));
    expect(screen.queryByRole("menuitem", { name: /Stop answering pings/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: /Stop reading/ }));
    await waitFor(() => expect(calls).toContain("stream_fault"));

    // Production asks first, and Cancel runs nothing.
    act(() => selectEnvironment("p-personal", "e2"));
    calls.length = 0;
    await userEvent.click(screen.getByRole("button", { name: "Test a failure" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Drop all/ }));
    await userEvent.click((await dialog()).getByRole("button", { name: "Cancel" }));
    expect(calls).not.toContain("stream_drop");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Test a failure" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Invalid JSON/ }));
    await userEvent.click((await dialog()).getByRole("button", { name: "Run the test" }));
    await waitFor(() => expect(calls).toContain("stream_send"));
  });

  it("runs a session again with the messages it sent, and keeps them as a script", async () => {
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    await status(socketStatus, 0);
    const chat = within(await screen.findByRole("region", { name: "Chat of You" }));
    await userEvent.type(chat.getByRole("textbox", { name: "Message as You" }), "Hi all{Enter}");
    await waitFor(() => expect(calls).toContain("stream_send"));

    await userEvent.click(screen.getByRole("button", { name: /^More for/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Keep as script" }));
    await userEvent.click((await dialog()).getByRole("button", { name: "Keep script" }));
    await save();
    expect(world.rows[0]).toMatchObject({ settings: { script: [{ participant: 0, payload: { type: "text" } }] } });

    calls.length = 0;
    await userEvent.click(screen.getByRole("button", { name: /^More for/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Run session again" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));
    expect(calls).not.toContain("stream_send");
    await status(socketStatus, 0);
    await waitFor(() => expect(calls).toContain("stream_send"), { timeout: 12_000 });
  });

  it("uses a socket server through a chat window", async () => {
    await openSocketHome();
    await openPasted("wss://api.test/chat");
    await userEvent.click(screen.getByRole("button", { name: "Connect" }));
    await waitFor(() => expect(calls).toContain("stream_connect"));

    const item = (text: string, id: string, sender: string | null = null) => ({ type: "chat", text, id, sender });
    rows = [
      frame(1, "sent", "raw", { item: item("Hello", "a") }),
      frame(2, "received", "raw", { item: item("Hello", "a", "Me on the server") }),
      frame(3, "received", "raw", { item: { type: "typing", sender: "Sara" } }),
    ];
    await status(socketStatus, 0);
    await send({ type: "tick", session: 1, head: 3, sent: 1, received: 2 });

    const chat = within(await screen.findByRole("region", { name: "Chat of You" }));
    expect(await chat.findByText("Sara is typing…")).toBeInTheDocument();
    expect(chat.getAllByRole("button", { name: /Hello/ })).toHaveLength(1);
    await userEvent.type(chat.getByRole("textbox", { name: "Message as You" }), "Hi all{Enter}");
    await waitFor(() => expect(calls).toContain("stream_send"));
    expect(await violations()).toEqual([]);

    await userEvent.click(screen.getByRole("radio", { name: "Live values" }));
    expect(screen.queryByRole("region", { name: "Chat of You" })).not.toBeInTheDocument();
  });
});
