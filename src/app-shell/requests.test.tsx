import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "../lib/query";
import { clearDialogs } from "../components/dialog/dialogs";
import { useToasts } from "../components/toast/toast";
import { setConfirmProjectSwitch } from "../lib/workspace";
import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { memoryCollections } from "../test/fakeCollections";
import { FakeEnvironmentWorld } from "../test/fakeEnvironments";
import { fakeRealtime } from "../test/fakeRealtime";
import { memoryRequests, saved } from "../test/fakeRequests";
import { fakeWorkspace } from "../test/fakeWorkspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { setCollectionRepositoryForTests } from "../modules/collections/services/instance";
import { clearEnvironmentSelection } from "../modules/environments/environments";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { useOrganizationDialogs } from "../modules/organization/store/dialogs";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { emptyDraft } from "../modules/requests/services/models";
import { draftEdits } from "../modules/requests/services/draftEdits";
import { setSavedRequestRepositoryForTests } from "../modules/requests/services/instance";
import { keepUnsavedTabs, useRequestTabs } from "../modules/requests/requests";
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

// jsdom lays everything out at zero size, so the real panels would catch every click as a drag.
vi.mock("react-resizable-panels", () => ({
  Group: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Separator: () => <hr />,
}));

const project = "p-personal";
const encoder = new TextEncoder();
let sent: { draft: { method: string; url: string }; values: Record<string, string>; missingSecrets: string[] }[];
let sendOutcome: () => unknown;
let located: unknown[];
let kept: { name: string; draft: unknown }[];
let requests: ReturnType<typeof memoryRequests>;
let collections: ReturnType<typeof memoryCollections>;

const meta = (bodyId: string) => ({
  bodyId,
  status: 200,
  reason: "OK",
  headers: [{ name: "content-type", values: ["application/json"] }],
  durationMs: 42,
  sizeBytes: 1536,
  validUtf8: true,
  hasPretty: true,
  schemaTest: null,
  source: "json",
  mindMapCandidate: true,
});

async function open(path = "/request") {
  render(<App router={createAppRouter(path)} />);
  await screen.findByRole("navigation", { name: "Sections" });
}

/** The page is hidden from queries until the closing dialog is gone. */
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

beforeEach(() => {
  clearDialogs();
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  sent = [];
  kept = [];
  located = [];
  sendOutcome = () => meta("b1");
  const base = fakeBackend();
  core.invoke.mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    if (cmd === "send_request") {
      sent.push(args as never);
      const outcome = sendOutcome();
      if (outcome instanceof Error) throw { kind: "network", message: outcome.message };
      return outcome;
    }
    if (cmd === "read_response_body") {
      const text = args?.["view"] === "pretty" ? '{\n  "name": "Ada"\n}' : '{"name":"Ada"}';
      return encoder.encode(text).buffer;
    }
    if (cmd === "cancel_request" || cmd === "release_response") return null;
    if (cmd === "response_mind_map") {
      return {
        unavailableReason: null,
        nodes: [
          { id: 0, parentId: null, label: "JSON", value: "{2}", isScalar: false, children: [1, 2] },
          { id: 1, parentId: 0, label: "name", value: "Ada", isScalar: true, children: [] },
          { id: 2, parentId: 0, label: "tags", value: "[1]", isScalar: false, children: [3] },
          { id: 3, parentId: 2, label: "[0]", value: "math", isScalar: true, children: [] },
        ],
      };
    }
    if (cmd === "response_json_location") {
      located.push(args as never);
      return 3;
    }
    if (cmd === "pending_request_drafts") return [...kept];
    if (cmd === "save_request_drafts") {
      const drafts = (args?.["drafts"] ?? []) as never[];
      kept.push(...drafts);
      return drafts.length;
    }
    if (cmd === "clear_request_drafts") {
      kept.length = 0;
      return null;
    }
    return base.invoke(cmd, args as never);
  });
  const world = fakeWorkspace();
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  setConfirmProjectSwitch(async () => true);
  collections = memoryCollections(
    [
      { id: "c1", projectId: project, name: "Users API", position: 0, version: 1 },
      { id: "c2", projectId: project, name: "Billing", position: 1, version: 1 },
    ],
    project,
  );
  setCollectionRepositoryForTests(collections.repo);
  requests = memoryRequests([
    saved("r1", "c1", "List users", { ...emptyDraft(), method: "GET", url: "https://api.test/users" }),
  ]);
  setSavedRequestRepositoryForTests(requests.repo);
  setEnvironmentBackendForTests(
    new FakeEnvironmentWorld([
      {
        id: "e1",
        projectId: project,
        name: "Local",
        isProduction: false,
        version: 1,
        variables: [{ id: "v1", key: "baseUrl", value: "http://localhost:3000", secret: false, enabled: true, missingOnDevice: false }],
      },
    ]).repository,
    new FakeEnvironmentWorld([]).secrets,
  );
  setRealtimeFactoryForTests(() => fakeRealtime().realtime);
  clearEnvironmentSelection();
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useOrganizationDialogs.setState({ open: null });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
  useRequestTabs.setState({ tabs: [], activeId: null });
});

const sidebar = () => screen.getByRole("complementary");
const newTab = async () => {
  const header = await screen.findByRole("banner");
  await userEvent.click(within(header).getByRole("button", { name: "New request" }));
};
const urlField = () => screen.getByRole("combobox", { name: "Request URL" });
/** After a navigation, which draws the next page a moment later. */
const findUrlField = () => screen.findByRole("combobox", { name: "Request URL" });

describe("request tabs", () => {
  it("opens a saved request from the sidebar and shows it in a tab", async () => {
    await open("/collections");
    await userEvent.click(await within(sidebar()).findByRole("button", { name: "Expand Users API" }));
    await userEvent.click(await within(sidebar()).findByRole("button", { name: /^GET\s*List users$/ }));
    const tabs = await screen.findByRole("tablist", { name: "Open requests" });
    expect(tabs).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /List users/ })).toHaveAttribute("aria-selected", "true");
    expect(await findUrlField()).toHaveValue("https://api.test/users");
  });

  it("starts empty, opens a new request and marks edits with a dot", async () => {
    await open();
    expect(await screen.findByText("No open requests")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "New request" }));
    await userEvent.type(urlField(), "example.test");
    const tab = screen.getByRole("tab", { name: /Untitled request/ });
    expect(within(tab).getByRole("img", { name: "Unsaved changes" })).toBeInTheDocument();
  });

  it("opens a request from the welcome screen card", async () => {
    await open("/collections");
    await userEvent.click(await screen.findByRole("button", { name: /New HTTP request.*Choose a method/ }));
    expect(await screen.findByRole("tab", { name: /Untitled request/ })).toBeInTheDocument();
  });

  it("asks before closing a tab with unsaved edits", async () => {
    await open();
    await newTab();
    await userEvent.type(urlField(), "a");
    await userEvent.click(screen.getByRole("button", { name: "Close Untitled request" }));
    expect(await screen.findByText('Close "Untitled request"?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    expect(useRequestTabs.getState().tabs).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Close Untitled request" }));
    await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(useRequestTabs.getState().tabs).toHaveLength(0));
  });
});

describe("collection overview", () => {
  it("opens a request and starts a new one", async () => {
    await open("/collections");
    await userEvent.click(await within(sidebar()).findByRole("button", { name: "Users API" }));
    await screen.findByRole("heading", { name: "Users API" });
    const main = screen.getByRole("main");
    await userEvent.click(await within(main).findByRole("button", { name: /List users/ }));
    expect(await findUrlField()).toHaveValue("https://api.test/users");

    await userEvent.click(within(sidebar()).getByRole("button", { name: "Users API" }));
    await screen.findByRole("heading", { name: "Users API" });
    await userEvent.click(await within(screen.getByRole("main")).findByRole("button", { name: "New HTTP request" }));
    expect(await findUrlField()).toHaveValue("");
  });

  it("keeps the collection on show until the next section replaces it", async () => {
    await open("/collections");
    await userEvent.click(await within(sidebar()).findByRole("button", { name: "Users API" }));
    await screen.findByRole("heading", { name: "Users API" });
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(document.body.textContent));
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    observer.disconnect();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.join()).not.toContain("Collection not found.");
    expect(screen.queryByRole("textbox", { name: "Filter requests" })).toBeNull();
  });
});

const openGraphql = async () => {
  await open("/collections");
  await userEvent.click(await within(sidebar()).findByRole("button", { name: "Users API" }));
  await screen.findByRole("heading", { name: "Users API" });
  await userEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "New GraphQL request" }));
  await screen.findByRole("textbox", { name: "GraphQL query" });
};
const setGraphql = (change: Parameters<typeof draftEdits.setGraphql>[0]) =>
  act(() => {
    useRequestTabs.getState().editActive((d) => ({ ...d, url: "https://api.test/graphql" }));
    draftEdits.setGraphql(change);
  });

describe("GraphQL request", () => {
  it("has a query and variables in place of a method and body, and is not unsaved until edited", async () => {
    await openGraphql();
    expect(screen.getByRole("textbox", { name: "GraphQL variables" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Body" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Params" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /GQL.*Untitled request/ })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Unsaved changes" })).not.toBeInTheDocument();
  });

  it("does not send until one of several operations is chosen", async () => {
    await openGraphql();
    setGraphql({ query: "query A { a } query B { b }" });
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(await screen.findByText("Choose which operation to run.")).toBeInTheDocument();
    expect(sent).toHaveLength(0);

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Operation" }), "B");
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.draft).toMatchObject({ method: "POST", body: { type: "graphql", graphql: { operationName: "B" } } });
  });

  it("shows the errors of a failed operation", async () => {
    sendOutcome = () => ({
      ...meta("b1"),
      graphql: {
        outcome: "failed",
        executed: false,
        errorCount: 1,
        errors: [{ message: "Unknown field", code: null, locations: [{ line: 1, column: 3 }], path: [], details: null }],
      },
    });
    await openGraphql();
    setGraphql({ query: "{ nope }" });
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(await screen.findByText("GraphQL errors")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Errors/, selected: true })).toBeInTheDocument();
    expect(screen.getByText("Unknown field")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Query line 1, column 3" }));
  });
});

describe("tab keyboard", () => {
  it("moves with the arrows, Home and End, and closes with Delete", async () => {
    await open();
    await newTab();
    await newTab();
    await newTab();
    const tabs = () => screen.getAllByRole("tab", { name: /New request|Untitled/ });
    const selected = () => tabs().findIndex((tab) => tab.getAttribute("aria-selected") === "true");
    expect(selected()).toBe(2);
    tabs()[2]!.focus();
    await userEvent.keyboard("{Home}");
    expect(selected()).toBe(0);
    await userEvent.keyboard("{ArrowRight}");
    expect(selected()).toBe(1);
    await userEvent.keyboard("{End}");
    expect(selected()).toBe(2);
    await userEvent.keyboard("{Delete}");
    expect(tabs()).toHaveLength(2);
  });
});

describe("sending", () => {
  it("sends with Ctrl+Enter and shows status, time, size and the body", async () => {
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/users");
    expect(screen.getByText("Send a request to see the response.")).toBeInTheDocument();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(await screen.findByText("200 OK")).toBeInTheDocument();
    expect(screen.getByText("42 ms")).toBeInTheDocument();
    expect(screen.getByText("1.5 KB")).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.draft).toMatchObject({ method: "GET", url: "https://api.test/users" });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Response body" }).textContent).toContain('"name"'));
  });

  it("passes the active environment's variables to Rust", async () => {
    await open();
    await newTab();
    await userEvent.click(await screen.findByRole("button", { name: /Environment:/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Local/ }));
    await userEvent.type(urlField(), "{{baseUrl}}/users");
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    await screen.findByText("200 OK");
    expect(sent[0]?.values).toEqual({ baseUrl: "http://localhost:3000" });
  });

  it("shows a failure with Retry", async () => {
    sendOutcome = () => new Error("Could not connect to the server.");
    await open();
    await newTab();
    await userEvent.type(urlField(), "http://localhost:1");
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(await screen.findByText("Request failed")).toBeInTheDocument();
    expect(screen.getByText("Could not connect to the server.")).toBeInTheDocument();
    sendOutcome = () => meta("b2");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("200 OK")).toBeInTheDocument();
  });
});

describe("saving", () => {
  it("saves a new request into a collection with Ctrl+S, then the dot goes away", async () => {
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/orders");
    await userEvent.keyboard("{Control>}s{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Save request" });
    const name = within(dialog).getByRole("textbox", { name: "Request name" });
    await userEvent.clear(name);
    await userEvent.type(name, "List orders");
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Collection" }), "Billing");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(requests.calls).toContain("create List orders @0"));
    const tab = await screen.findByRole("tab", { name: /List orders/ });
    await waitFor(() => expect(within(tab).queryByRole("img", { name: "Unsaved changes" })).not.toBeInTheDocument());
  });

  it("asks Load theirs or Overwrite when someone saved first", async () => {
    await open("/collections");
    await userEvent.click(await within(sidebar()).findByRole("button", { name: "Expand Users API" }));
    await userEvent.click(await within(sidebar()).findByRole("button", { name: /^GET\s*List users$/ }));
    await userEvent.type(await findUrlField(), "/1");
    // A teammate saved version 2 meanwhile.
    const row = requests.rows[0];
    if (row) requests.rows[0] = { ...row, version: 2 };
    await userEvent.keyboard("{Control>}s{/Control}");
    expect(await screen.findByText("Changed by someone else")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Overwrite" }));
    await waitFor(() => expect(requests.rows[0]?.draft.url).toBe("https://api.test/users/1"));
  });
});

describe("params", () => {
  it("keeps the URL query and the Params table in step", async () => {
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/x?a=1");
    await userEvent.click(screen.getByRole("tab", { name: /Params/ }));
    expect(await screen.findByDisplayValue("a")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    const keys = screen.getAllByRole("textbox", { name: /^Key/ });
    await userEvent.type(keys[1] as HTMLElement, "b");
    await userEvent.type(screen.getAllByRole("textbox", { name: /^Value/ })[1] as HTMLElement, "2");
    expect(urlField()).toHaveValue("https://api.test/x?a=1&b=2");
  });
});

describe("draft recovery", () => {
  it("keeps only tabs with unsaved edits, and restores them from the menu", async () => {
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/keep");
    await newTab();
    const result = await keepUnsavedTabs();
    expect(result).toEqual({ ok: true, value: 1 });
    expect(kept).toHaveLength(1);
    useRequestTabs.getState().closeAll();

    await userEvent.click(within(await screen.findByRole("banner")).getByRole("button", { name: "More options" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Restore 1 unsaved from this device" }));
    await waitFor(() => expect(useRequestTabs.getState().tabs).toHaveLength(1));
    expect(urlField()).toHaveValue("https://api.test/keep");
    expect(kept).toHaveLength(0);
  });
});

describe("schema tests", () => {
  const failed = {
    status: "failed",
    incomplete: false,
    issues: [{ path: ["id"], anchor: [], condition: "Required property is missing" }],
  };

  it("shows the verdict, jumps to an issue and opens the Test tab to edit", async () => {
    sendOutcome = () => ({ ...meta("b1"), schemaTest: failed });
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/users");
    await userEvent.click(screen.getByRole("tab", { name: "Test" }));
    await userEvent.click(screen.getByRole("switch"));
    expect(useRequestTabs.getState().tabs[0]?.draft.responseSchemaEnabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    const inspector = await screen.findByRole("region", { name: "Schema test" });
    expect(within(inspector).getByText("Schema failed")).toBeInTheDocument();
    expect(within(inspector).getByText("$.id")).toBeInTheDocument();
    expect(within(inspector).getByText("Required property is missing · Linked to $")).toBeInTheDocument();
    await userEvent.click(within(inspector).getByRole("button", { name: /\$\.id/ }));
    await waitFor(() => expect(located).toHaveLength(1));
    expect(located[0]).toMatchObject({ view: "pretty", path: [] });
    await userEvent.click(screen.getByRole("tab", { name: "Params" }));
    await userEvent.click(within(inspector).getByRole("button", { name: "Edit schema" }));
    expect(await screen.findByRole("textbox", { name: "Response JSON schema" })).toBeInTheDocument();
  });

  it("tells when the schema changed since the response", async () => {
    sendOutcome = () => ({ ...meta("b1"), schemaTest: { status: "passed", incomplete: false, issues: [] } });
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/users");
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(await screen.findByText("Schema passed")).toBeInTheDocument();
    expect(screen.queryByText("Schema changed since this response")).not.toBeInTheDocument();
    useRequestTabs.getState().editActive((d) => ({ ...d, responseSchemaSource: "{}" }));
    expect(await screen.findByText("Schema changed since this response")).toBeInTheDocument();
  });
});

describe("mind map", () => {
  const send = async () => {
    await open();
    await newTab();
    await userEvent.type(urlField(), "https://api.test/users");
    await userEvent.click(screen.getByRole("button", { name: /^Send/ }));
    await screen.findByText("200 OK");
  };

  it("draws the response as a tree and expands a branch", async () => {
    await send();
    await userEvent.click(screen.getByRole("radio", { name: "Mind Map" }));
    const map = await screen.findByRole("group", { name: "Mind map" });
    expect(within(map).getByText("JSON: {2}")).toBeInTheDocument();
    expect(within(map).getByText("name: Ada")).toBeInTheDocument();
    // Branches start closed, except the root.
    expect(within(map).queryByText("[0]: math")).not.toBeInTheDocument();
    await userEvent.click(within(map).getByRole("button", { name: "tags: [1]" }));
    expect(within(map).getByText("[0]: math")).toBeInTheDocument();
  });

  it("finds in the map, opening the branch of the match", async () => {
    await send();
    await userEvent.click(screen.getByRole("radio", { name: "Mind Map" }));
    await screen.findByRole("group", { name: "Mind map" });
    await userEvent.click(screen.getByRole("button", { name: "Find in response" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Find in body" }), "MATH");
    expect(await screen.findByText("1 / 1")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Mind map" })).getByText("[0]: math")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("textbox", { name: "Find in body" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Find in body" }), "zzz");
    expect(await screen.findByText("No results")).toBeInTheDocument();
  });

  it("is not offered for a response that does not look like JSON", async () => {
    sendOutcome = () => ({ ...meta("b1"), source: null, mindMapCandidate: false, hasPretty: false });
    await send();
    expect(screen.queryByRole("radio", { name: "Mind Map" })).not.toBeInTheDocument();
  });
});
