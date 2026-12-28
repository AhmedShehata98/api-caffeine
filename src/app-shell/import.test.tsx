import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fail } from "../lib/ipc/result";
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
import { clearEnvironmentSelection } from "../modules/environments/environments";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { useImportDialog } from "../modules/import/store/dialogState";
import { useOrganizationDialogs } from "../modules/organization/store/dialogs";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { emptyDraft } from "../modules/requests/services/models";
import { setSavedRequestRepositoryForTests } from "../modules/requests/services/instance";
import { useRequestTabs } from "../modules/requests/requests";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { App } from "./App";
import { createAppRouter } from "./router";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("react-resizable-panels", () => ({
  Group: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Panel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Separator: () => <hr />,
}));

const project = "p-personal";

type Parsed = { name: string; requests: { name: string; draft: unknown }[]; skipped: string[] };
let curl: (command: string) => Parsed | { kind: string; message: string };
let picked: () => Parsed | null | { kind: string; message: string };
let requests: ReturnType<typeof memoryRequests>;
let collections: ReturnType<typeof memoryCollections>;

const draft = (url: string, extra: Record<string, unknown> = {}) => ({ ...emptyDraft(), method: "POST", url, ...extra });
const one = (name: string, url: string, skipped: string[] = [], extra: Record<string, unknown> = {}): Parsed => ({
  name,
  requests: [{ name, draft: draft(url, extra) }],
  skipped,
});

async function open(path = "/collections") {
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
  curl = () => one("POST /users", "https://api.test/users");
  picked = () => null;
  const base = fakeBackend();
  core.invoke.mockImplementation(async (cmd: string, args?: Parameters<typeof base.invoke>[1]) => {
    if (cmd === "parse_curl_command") {
      const outcome = curl(String(args && "command" in args ? args["command"] : ""));
      if ("kind" in outcome) throw outcome;
      return outcome;
    }
    if (cmd === "pick_postman_collection") {
      const outcome = picked();
      if (outcome && "kind" in outcome) throw outcome;
      return outcome;
    }
    if (cmd === "pending_request_drafts") return [];
    return base.invoke(cmd, args);
  });
  const world = fakeWorkspace();
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  setConfirmProjectSwitch(async () => true);
  collections = memoryCollections([], project);
  setCollectionRepositoryForTests(collections.repo);
  requests = memoryRequests([]);
  setSavedRequestRepositoryForTests(requests.repo);
  setEnvironmentBackendForTests(new FakeEnvironmentWorld([]).repository, new FakeEnvironmentWorld([]).secrets);
  setRealtimeFactoryForTests(() => fakeRealtime().realtime);
  clearEnvironmentSelection();
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useOrganizationDialogs.setState({ open: null });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
  useRequestTabs.setState({ tabs: [], activeId: null });
  useImportDialog.setState({ open: false });
});

const sidebar = () => screen.getByRole("complementary");
/** Dialogs open one render after the click, so this waits. */
const dialog = () => screen.findByRole("dialog");
async function openDialog() {
  await userEvent.click(await within(sidebar()).findByRole("button", { name: "Import" }));
  await screen.findByRole("dialog", { name: "Import" });
}
const typeCommand = async (text: string) => userEvent.type(within(await dialog()).getByRole("textbox", { name: "cURL command" }), text);

describe("cURL import", () => {
  it("opens a pasted command as a new unsaved tab", async () => {
    await open();
    await openDialog();
    await typeCommand("curl -X POST https://api.test/users");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Import" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const tab = useRequestTabs.getState().tabs[0];
    expect(tab?.name).toBe("POST /users");
    expect(tab?.draft.method).toBe("POST");
    expect(tab?.draft.url).toBe("https://api.test/users");
    expect(tab?.savedRequestId).toBeNull();
    // The request screen is showing it.
    expect(await screen.findByRole("combobox", { name: "Request URL" })).toHaveValue("https://api.test/users");
  });

  it("shows query params in the Params table", async () => {
    curl = () => one("GET /s", "https://api.test/s?q=dart&page=2");
    await open();
    await openDialog();
    await typeCommand("curl x");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Import" }));
    await waitFor(() => expect(useRequestTabs.getState().tabs).toHaveLength(1));
    expect(useRequestTabs.getState().tabs[0]?.draft.params).toEqual([
      { key: "q", value: "dart", enabled: true },
      { key: "page", value: "2", enabled: true },
    ]);
  });

  it("lists options that were ignored and keeps the dialog open", async () => {
    curl = () => one("GET api.test", "https://api.test", ["Option --max-time was ignored."]);
    await open();
    await openDialog();
    await typeCommand("curl x");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Import" }));

    expect(await within(await dialog()).findByText("Imported 1 request.")).toBeInTheDocument();
    expect(within(await dialog()).getByText(/Option --max-time was ignored\./)).toBeInTheDocument();
    expect(within(await dialog()).getByText("Skipped (1)")).toBeInTheDocument();
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Done" }));
    await closed();
  });

  it("shows why a command cannot be read and keeps the dialog open", async () => {
    curl = () => ({ kind: "validation", message: "This does not look like a cURL command." });
    await open();
    await openDialog();
    await typeCommand("hello");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Import" }));

    expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("This does not look like a cURL command.");
    expect(useRequestTabs.getState().tabs).toHaveLength(0);
  });
});

const choose = async () => {
  await userEvent.click(within(await dialog()).getByRole("tab", { name: "Postman" }));
  await userEvent.click(within(await dialog()).getByRole("button", { name: "Choose file" }));
};

describe("Postman import", () => {
  const collection: Parsed = {
    name: "Petstore",
    requests: [
      { name: "List pets", draft: draft("{{baseUrl}}/pets?limit=10", { method: "GET", params: [{ key: "offset", value: "5", enabled: false }] }) },
      { name: "Admin / Create user", draft: draft("https://api.test/users") },
      { name: "Search", draft: draft("https://api.test/search", { method: "GET" }) },
    ],
    skipped: ['Auth type "oauth2" on "Graph" is not supported.', "Scripts on \"Admin\" were skipped."],
  };
  it("creates a collection with its requests and shows a summary", async () => {
    picked = () => collection;
    await open();
    await openDialog();
    await choose();

    expect(await within(await dialog()).findByText('Imported 3 requests into "Petstore".')).toBeInTheDocument();
    expect(within(await dialog()).getByText("Skipped (2)")).toBeInTheDocument();
    expect(within(await dialog()).getByText(/Auth type "oauth2" on "Graph" is not supported\./)).toBeInTheDocument();
    expect(collections.rows.map((c) => c.name)).toEqual(["Petstore"]);
    expect(requests.rows.map((r) => [r.name, r.position])).toEqual([
      ["List pets", 0],
      ["Admin / Create user", 1],
      ["Search", 2],
    ]);
    // Enabled query params come from the URL; the disabled one is kept after them.
    expect(requests.rows[0]?.draft.params).toEqual([
      { key: "limit", value: "10", enabled: true },
      { key: "offset", value: "5", enabled: false },
    ]);

    await userEvent.click(within(await dialog()).getByRole("button", { name: "Done" }));
    await closed();
    expect(await within(sidebar()).findByText("Petstore")).toBeInTheDocument();
  });

  it("does nothing when the file dialog is cancelled", async () => {
    picked = () => null;
    await open();
    await openDialog();
    await choose();
    expect(collections.rows).toHaveLength(0);
    expect(within(await dialog()).getByRole("button", { name: "Choose file" })).toBeInTheDocument();
  });

  it("reports a file that is not a collection", async () => {
    picked = () => ({ kind: "validation", message: "This file is not a Postman collection." });
    await open();
    await openDialog();
    await choose();
    expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("This file is not a Postman collection.");
    expect(collections.rows).toHaveLength(0);
  });

  it("refuses a collection with no requests", async () => {
    picked = () => ({ name: "Empty", requests: [], skipped: [] });
    await open();
    await openDialog();
    await choose();
    expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("The collection has no requests to import.");
    expect(collections.rows).toHaveLength(0);
  });

  it("shows a storage failure and does not claim anything was imported", async () => {
    picked = () => collection;
    setSavedRequestRepositoryForTests({
      ...requests.repo,
      create: async () => fail({ kind: "storage", message: "Disk is full." }),
    });
    await open();
    await openDialog();
    await choose();
    expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("Disk is full.");
    expect(within(await dialog()).queryByText(/^Imported/)).not.toBeInTheDocument();
  });
});

describe("where Import is offered", () => {
  it("is in the top bar overflow menu", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "More options" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Import/ }));
    expect(await screen.findByRole("dialog", { name: "Import" })).toBeInTheDocument();
  });

  it("is on the welcome screen when there are no collections", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: /cURL \/ Postman/ }));
    expect(await screen.findByRole("dialog", { name: "Import" })).toBeInTheDocument();
  });
});
