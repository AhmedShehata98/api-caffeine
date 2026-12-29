import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearDialogs } from "../components/dialog/dialogs";
import { useToasts } from "../components/toast/toast";
import { ok } from "../lib/ipc/result";
import { queryClient } from "../lib/query";
import { setConfirmProjectSwitch } from "../lib/workspace";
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
import { discardStreamDrafts, unsavedStreamCount } from "../modules/streaming/store/drafts";
import { useStreamView } from "../modules/streaming/store/view";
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

let world: FakeStreamWorld;
let workspace: ReturnType<typeof fakeWorkspace>;
let calls: string[];

beforeEach(() => {
  clearDialogs();
  discardStreamDrafts();
  useStreamView.setState({ lastId: null });
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  world = new FakeStreamWorld();
  calls = [];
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
        return null;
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

const dialog = async () => within(await screen.findByRole("dialog"));
const address = () => screen.getByRole("textbox", { name: "Address or cURL command" });

async function openHome() {
  render(<App router={createAppRouter("/streaming")} />);
  await screen.findByRole("heading", { name: "Server-sent events" });
  await screen.findByRole("heading", { name: "Your connections" });
}

/** Pastes into the address field and opens what it recognised. */
async function openPasted(text: string) {
  await userEvent.click(address());
  await userEvent.paste(text);
  const button = screen.getByRole("button", { name: "Open" });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
  await screen.findByRole("heading", { name: "Ready to connect" });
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

describe("Streaming", () => {
  it("opens a pasted address without connecting, and saves it", async () => {
    await openHome();
    await openPasted("https://api.test/v1/events?room=1");
    expect(screen.getByRole("heading", { name: "api.test/v1/events" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ready to connect" })).toBeInTheDocument();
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
    await screen.findByRole("heading", { name: "Ready to connect" });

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
});
