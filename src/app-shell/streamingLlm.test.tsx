import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearDialogs } from "../components/dialog/dialogs";
import { useToasts } from "../components/toast/toast";
import { queryClient } from "../lib/query";
import { setConfirmProjectSwitch } from "../lib/workspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { setCollectionRepositoryForTests } from "../modules/collections/services/instance";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { setSavedRequestRepositoryForTests } from "../modules/requests/services/instance";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { useSettingsStore } from "../modules/settings/store/settings";
import { discardStreamWork } from "../modules/streaming/services/discard";
import { setStreamConnectionRepositoryForTests } from "../modules/streaming/services/instance";
import { useStreamView } from "../modules/streaming/store/view";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { memoryCollections } from "../test/fakeCollections";
import { FakeEnvironmentWorld } from "../test/fakeEnvironments";
import { fakeRealtime } from "../test/fakeRealtime";
import { memoryRequests } from "../test/fakeRequests";
import { FakeStreamWorld } from "../test/fakeStreamConnections";
import { fakeWorkspace } from "../test/fakeWorkspace";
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

let world: FakeStreamWorld;
/** The channel of the last question, to play what Rust would send. */
let events: { onmessage: (message: unknown) => void };
/** What Rust was given for each question. */
let asked: { url: string; messages: { role: string; text: string }[] }[];
let saved: { messages: { role: string; text: string }[] }[];
let listed: unknown;
let opened: unknown[];

beforeEach(() => {
  clearDialogs();
  discardStreamWork();
  useStreamView.setState({ protocol: "llm", lastIds: {}, composers: {} });
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  world = new FakeStreamWorld();
  asked = [];
  saved = [];
  opened = [];
  listed = { models: [{ id: "gpt-test", name: "gpt-test", contextTokens: 128000, outputTokens: null }], problem: null };
  const base = fakeBackend();
  core.invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    switch (cmd) {
      case "pending_request_drafts":
        return [];
      case "stream_read_secrets":
        return world.device.get(args?.["connectionId"] as string) ?? {};
      case "stream_write_secrets":
        world.device.set(args?.["connectionId"] as string, args?.["values"] as Record<string, string>);
        return null;
      case "stream_set_scope":
      case "stream_disconnect":
      case "stream_forget":
      case "stream_chats_keep":
      case "stream_chats_delete":
        return null;
      case "stream_chats_list":
        return [];
      case "stream_chat_save":
        saved.push(args?.["chat"] as (typeof saved)[number]);
        return null;
      case "stream_chat_add_image":
        return { id: "img1", name: args?.["name"], mediaType: "image/png", size: 3, resized: false };
      case "stream_chat_image":
        return new TextEncoder().encode("abc").buffer;
      case "open_external":
        opened.push(args?.["url"]);
        return null;
      case "stream_llm_models":
        return listed;
      case "stream_rows":
        return { rows: [], first: 1, head: 0 };
      case "stream_connect": {
        events = args?.["events"] as typeof events;
        const { kind } = args!["target"] as { kind: { request: { url: string }; messages: (typeof asked)[number]["messages"] } };
        asked.push({ url: kind.request.url, messages: kind.messages });
        return 1;
      }
      default:
        return base.invoke(cmd, args as Parameters<typeof base.invoke>[1]);
    }
  });
  const workspace = fakeWorkspace();
  setAuthRepositoryForTests(fakeAuthRepository().repo);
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

const answer = (part: Record<string, unknown>) =>
  act(async () =>
    events.onmessage({ type: "answer", session: 1, text: "", reasoning: "", usage: null, stop: null, error: null, ended: false, firstTextMs: 40, ...part }),
  );
const status = (value: unknown) => act(async () => events.onmessage({ type: "status", session: 1, participant: 0, status: value }));

async function violations() {
  // jsdom draws nothing, so contrast is checked in contrast.test.ts.
  const rules = { "color-contrast": { enabled: false }, region: { enabled: false } };
  const result = await axe.run(document.body, { rules });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`);
}

async function openProvider(name: string | RegExp) {
  render(<App router={createAppRouter("/streaming/llm")} />);
  await screen.findByRole("heading", { name: "Chat with a model" });
  const button = screen.getByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  await screen.findByRole("heading", { name: "What would you like to ask?" });
}

const message = () => screen.getByRole("textbox", { name: "Message" });
/** The field in the bar; Set up has the same one. */
const model = () => screen.getAllByRole("combobox", { name: "Model" })[0]!;

async function ask(text: string) {
  await userEvent.type(message(), `${text}{Enter}`);
}

describe("chat with a model", () => {
  it("goes from a provider to a streamed answer", async () => {
    await openProvider("OpenAI");
    expect(await violations()).toEqual([]);
    await userEvent.type(screen.getByLabelText("API key"), "sk-test");

    await userEvent.click(model());
    await userEvent.click(await screen.findByRole("option", { name: /gpt-test/ }));
    await ask("Hello");

    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]?.url).toBe("https://api.openai.com/v1/responses");
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();

    await answer({ text: "Hi " });
    await answer({ text: "there", ended: true, stop: { type: "complete" } });
    await status({ state: "closed", by: "server", code: null, reason: null });

    const chat = within(screen.getByRole("list", { name: "Chat" }));
    expect(chat.getByText("Hi there")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
    await waitFor(() => expect(saved.at(-1)?.messages.map((m) => m.text)).toEqual(["Hello", "Hi there"]));
    expect(await violations()).toEqual([]);
  });

  it("takes a typed model when the server has no list, and keeps the question when it fails", async () => {
    listed = { models: [], problem: { message: "There is no list here", reason: "rejected", reply: null } };
    await openProvider(/Ollama/);
    await userEvent.type(model(), "llama-test{Enter}");
    await ask("First");
    await waitFor(() => expect(asked).toHaveLength(1));
    await status({ state: "failed", problem: { message: "Could not connect", reason: "noAnswer", reply: null } });

    expect(screen.getByText("Is Ollama running?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(asked).toHaveLength(2));
    // The failed answer is not sent back.
    expect(asked[1]?.messages.map((m) => [m.role, m.text])).toEqual([["user", "First"]]);
  });

  it("stops an answer, then lets the last question be changed", async () => {
    await openProvider(/Ollama/);
    await userEvent.type(model(), "llama-test{Enter}");
    await ask("Count");
    await waitFor(() => expect(asked).toHaveLength(1));
    await answer({ text: "1 2" });
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    await status({ state: "closed", by: "user", code: null, reason: null });

    expect(screen.getByText("Stopped")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit this question" }));
    expect(message()).toHaveValue("Count");
  });

  it("attaches an image and sends it with the question", async () => {
    await openProvider(/Ollama/);
    await userEvent.type(model(), "llama-test{Enter}");
    await userEvent.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, new File(["abc"], "cup.png", { type: "image/png" }));
    expect(await screen.findByRole("list", { name: "Attached images" })).toHaveTextContent("cup.png");

    await ask("What is this?");
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(await screen.findByRole("img", { name: "cup.png" })).toHaveAttribute("src", "data:image/png;base64,YWJj");
  });

  it("lays out Markdown without running or loading anything", async () => {
    await openProvider(/Ollama/);
    await userEvent.type(model(), "llama-test{Enter}");
    await ask("Show me");
    await waitFor(() => expect(asked).toHaveLength(1));
    await answer({
      text: "**bold** [docs](https://a.test/x) [bad](javascript:alert(1)) ![pic](https://a.test/p.png)\n\n<script>x()</script>\n\n| a |\n| - |\n| 1 |",
      ended: true,
    });
    await status({ state: "closed", by: "server", code: null, reason: null });

    const chat = screen.getByRole("list", { name: "Chat" });
    expect(await within(chat).findByRole("table")).toBeInTheDocument();
    expect(within(chat).getByText("bold").tagName).toBe("STRONG");
    expect(chat.querySelector("script, img")).toBeNull();
    expect(chat.querySelector('a[href^="javascript:"]')).toBeNull();
    await userEvent.click(within(chat).getByRole("link", { name: "docs" }));
    expect(opened).toEqual(["https://a.test/x"]);
    expect(await violations()).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "Plain text" }));
    expect(within(chat).queryByRole("table")).not.toBeInTheDocument();
  });

  it.each([
    [{ reason: "unauthorized", status: 401 }, "The key was refused", "Check the key"],
    [{ reason: "rejected", status: 404 }, "The address or the model was not found", "Open Set up"],
    [{ reason: "rejected", status: 429 }, "No answer", "Retry"],
  ])("says what to do when the server refuses (%o)", async ({ reason, status: code }, title, action) => {
    await openProvider(/Ollama/);
    await userEvent.type(model(), "llama-test{Enter}");
    await ask("Hi");
    await waitFor(() => expect(asked).toHaveLength(1));
    const reply = { status: code, statusText: "", headers: [], body: "", truncated: false };
    await status({ state: "failed", problem: { message: "Provider's words", reason, reply } });

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText("Provider's words")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: action })).toBeInTheDocument();
  });

  it.each([
    [{ type: "length" }, "Cut off at the output limit"],
    [{ type: "refused", reason: "Not allowed" }, "The model refused"],
    [null, "The answer ended early"],
  ])("says why an answer is not complete (%o)", async (stop, title) => {
    await openProvider(/Ollama/);
    await userEvent.type(model(), "llama-test{Enter}");
    await ask("Hi");
    await waitFor(() => expect(asked).toHaveLength(1));
    await answer({ text: "Part", stop, ended: stop !== null });
    await status({ state: "closed", by: "server", code: null, reason: null });
    expect(screen.getByText(title)).toBeInTheDocument();
  });
});
