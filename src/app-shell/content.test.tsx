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
import { fakeWorkspace } from "../test/fakeWorkspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { setCollectionRepositoryForTests } from "../modules/collections/services/instance";
import {
  activeEnvironmentId,
  clearEnvironmentSelection,
  discardEnvironmentEdits,
  selectEnvironment,
  unsavedEnvironmentName,
} from "../modules/environments/environments";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { useOrganizationDialogs } from "../modules/organization/store/dialogs";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { App } from "./App";
import { createAppRouter } from "./router";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

const project = "p-personal";
let world: ReturnType<typeof fakeWorkspace>;
let collections: ReturnType<typeof memoryCollections>;
let environments: FakeEnvironmentWorld;
let live: ReturnType<typeof fakeRealtime>;

async function open(path = "/collections") {
  render(<App router={createAppRouter(path)} />);
  await screen.findByRole("navigation", { name: "Sections" });
}

const collection = (id: string, name: string, position: number) => ({ id, projectId: project, name, position, version: 1 });

/** The page is hidden from queries until the closing dialog is gone. */
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

beforeEach(() => {
  clearDialogs();
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  world = fakeWorkspace();
  core.invoke.mockImplementation(fakeBackend().invoke);
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  setConfirmProjectSwitch(async () => true);
  collections = memoryCollections([collection("c1", "Users API", 0), collection("c2", "Billing", 1)], project);
  setCollectionRepositoryForTests(collections.repo);
  environments = new FakeEnvironmentWorld([
    {
      id: "e1",
      projectId: project,
      name: "Local",
      isProduction: false,
      version: 1,
      variables: [{ id: "v1", key: "baseUrl", value: "http://localhost:3000", secret: false, enabled: true, missingOnDevice: false }],
    },
  ]);
  setEnvironmentBackendForTests(environments.repository, environments.secrets);
  live = fakeRealtime();
  setRealtimeFactoryForTests(() => live.realtime);
  clearEnvironmentSelection();
  discardEnvironmentEdits();
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useOrganizationDialogs.setState({ open: null });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
});

const sidebar = () => screen.getByRole("complementary");

describe("sidebar", () => {
  it("lists the project's collections with a count and filters them", async () => {
    await open();
    expect(await within(sidebar()).findByText("Users API")).toBeInTheDocument();
    expect(within(sidebar()).getByText("Billing")).toBeInTheDocument();
    expect(within(sidebar()).getByText("0 requests")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Filter requests" }), "bill");
    expect(within(sidebar()).queryByText("Users API")).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole("textbox", { name: "Filter requests" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Filter requests" }), "zzz");
    expect(within(sidebar()).getByText("No matches")).toBeInTheDocument();
  });

  it("focuses the filter with Ctrl+K, only where the sidebar shows", async () => {
    await open();
    await within(sidebar()).findByText("Users API");
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(screen.getByRole("textbox", { name: "Filter requests" })).toHaveFocus();
  });

  it("creates a collection from the welcome screen card", async () => {
    await open();
    await within(sidebar()).findByText("Users API");
    await userEvent.click(within(screen.getByRole("main")).getByRole("button", { name: /New collection/ }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Collection name" }), "From welcome");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await closed();
    expect(await within(sidebar()).findByText("From welcome")).toBeInTheDocument();
  });

  it("creates, renames, duplicates and deletes a collection", async () => {
    await open();
    await within(sidebar()).findByText("Users API");
    await userEvent.click(screen.getByRole("button", { name: "New" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "New collection" }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Collection name" }), "  Orders ");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await closed();
    expect(await within(sidebar()).findByText("Orders")).toBeInTheDocument();
    expect(collections.calls).toContain("create Orders @2");

    await userEvent.click(within(sidebar()).getByRole("button", { name: "More for Orders" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const field = await screen.findByRole("textbox", { name: "Collection name" });
    await userEvent.clear(field);
    await userEvent.type(field, "Orders v2");
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    await closed();
    expect(await within(sidebar()).findByText("Orders v2")).toBeInTheDocument();

    await userEvent.click(within(sidebar()).getByRole("button", { name: "More for Billing" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    expect(await within(sidebar()).findByText("Billing copy")).toBeInTheDocument();

    await userEvent.click(within(sidebar()).getByRole("button", { name: "More for Billing copy" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText("This collection will be deleted.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await closed();
    await waitFor(() => expect(within(sidebar()).queryByText("Billing copy")).not.toBeInTheDocument());
  });

  it("opens a collection's overview and returns after deleting it", async () => {
    await open();
    await userEvent.click(await within(sidebar()).findByRole("button", { name: "Users API" }));
    expect(await screen.findByRole("heading", { name: "Users API" })).toBeInTheDocument();
    expect(screen.getByText("This collection has no requests yet.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    // Not the page's own Delete button, which has the same name.
    const confirm = await screen.findByRole("dialog");
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete" }));
    await closed();
    expect(await screen.findByText("Welcome to API Caffeine")).toBeInTheDocument();
    expect(collections.rows.map((c) => c.name)).toEqual(["Billing"]);
  });

  it("tells a viewer they cannot edit instead of writing", async () => {
    world.data.roles[project] = "viewer";
    await open();
    await within(sidebar()).findByText("Users API");
    await userEvent.click(within(sidebar()).getByRole("button", { name: "More for Users API" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    expect(useToasts.getState().toasts.map((t) => t.message)).toContain("You have view-only access to this project");
    expect(collections.calls).toEqual([]);
  });

  it("shows a collection a teammate adds, and drops one they delete", async () => {
    await open();
    await within(sidebar()).findByText("Users API");
    await waitFor(() => expect(live.calls).toContain("start u-1"));
    act(() =>
      live.emitChange({
        table: "collections",
        type: "insert",
        id: "c9",
        record: { id: "c9", project_id: project, name: "From Omar", position: 5, version: 1 },
      }),
    );
    expect(await within(sidebar()).findByText("From Omar")).toBeInTheDocument();
    act(() => live.emitChange({ table: "collections", type: "delete", id: "c1", record: {} }));
    await waitFor(() => expect(within(sidebar()).queryByText("Users API")).not.toBeInTheDocument());
  });
});

describe("environments", () => {
  it("picks the active environment for the top bar and the status bar", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: "Environment: No environment" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Local" }));
    expect(screen.getByRole("button", { name: "Environment: Local" })).toBeInTheDocument();
    expect(within(screen.getByRole("contentinfo")).getByText("Local · http://localhost:3000")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Environment: Local" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "No environment" }));
    expect(within(screen.getByRole("contentinfo")).getByText("No environment")).toBeInTheDocument();
  });

  it("creates an environment and keeps a secret on the device only", async () => {
    await open("/environments");
    await userEvent.click(await screen.findByRole("button", { name: "New environment" }));
    await userEvent.type(await screen.findByRole("textbox", { name: "Environment name" }), "Staging");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));
    await closed();
    expect(await screen.findByRole("heading", { name: "Staging" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add variable" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Key, row 1" }), "token");
    const value = screen.getByLabelText(/^Value, /);
    await userEvent.type(value, "s3cret");
    await userEvent.click(screen.getByRole("button", { name: "Secret, token", pressed: false }));
    // A secret is masked until the eye is pressed.
    expect(screen.getByLabelText(/^Value, /)).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show value, token" }));
    expect(screen.getByLabelText(/^Value, /)).toHaveAttribute("type", "text");

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
    expect(environments.device.get("env-1")).toBe('{"token":"s3cret"}');
    expect(JSON.stringify(environments.environments)).not.toContain("s3cret");
    // Turning the secret off asks first, because the value would be saved in plain text.
    await userEvent.click(screen.getByRole("button", { name: "Secret, token", pressed: true }));
    expect(await screen.findByText("Stop keeping this value secret?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await closed();
    expect(screen.getByRole("button", { name: "Secret, token", pressed: true })).toBeInTheDocument();
  });

  it("marks a secret that is not set on this device", async () => {
    environments.environments[0]!.variables.push({
      id: "v2",
      key: "apiKey",
      value: "",
      secret: true,
      enabled: true,
      missingOnDevice: false,
    });
    await open("/environments");
    await userEvent.click(await screen.findByRole("button", { name: "Local" }));
    expect(await screen.findByPlaceholderText("Not set on this device")).toBeInTheDocument();
  });

  it("renames, flags production and deletes with its secrets", async () => {
    environments.device.set("e1", '{"x":"1"}');
    await open("/environments");
    await userEvent.click(await screen.findByRole("button", { name: "Local" }));
    await userEvent.click(screen.getByRole("switch"));
    await waitFor(() => expect(environments.environments[0]?.isProduction).toBe(true));
    await userEvent.click(screen.getByRole("button", { name: "More for Local" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(await screen.findByText('Delete "Local" and its variables?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await closed();
    await waitFor(() => expect(environments.environments).toHaveLength(0));
    expect(environments.device.has("e1")).toBe(false);
    expect(await screen.findByText("Select or create an environment")).toBeInTheDocument();
  });

  it("asks before unsaved edits are lost, by choosing another environment or leaving", async () => {
    environments.environments.push({ id: "e2", projectId: project, name: "Prod", isProduction: true, version: 1, variables: [] });
    await open("/environments");
    await userEvent.click(await screen.findByRole("button", { name: "Local" }));
    await userEvent.type(await screen.findByLabelText("Value, baseUrl"), "/v2");

    await userEvent.click(screen.getByRole("button", { name: "Prod" }));
    const keep = await screen.findByRole("dialog", { name: "Discard changes?" });
    await userEvent.click(within(keep).getByRole("button", { name: "Cancel" }));
    await closed();
    expect(screen.getByLabelText("Value, baseUrl")).toHaveValue("http://localhost:3000/v2");

    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    const leave = await screen.findByRole("dialog", { name: "Discard changes?" });
    await userEvent.click(within(leave).getByRole("button", { name: "Discard" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(environments.environments[0]?.variables[0]?.value).toBe("http://localhost:3000");
  });

  it("drops edits with a message when a teammate deletes the environment being edited", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await open("/environments");
      await user.click(await screen.findByRole("button", { name: "Local" }));
      await user.type(await screen.findByLabelText("Value, baseUrl"), "/v2");
      await waitFor(() => expect(live.calls).toContain("start u-1"));
      environments.environments.length = 0;
      act(() => live.emitChange({ table: "environments", type: "delete", id: "e1", record: {} }));
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(
        await screen.findByText('"Local" is no longer available, so its unsaved changes were dropped.'),
      ).toBeInTheDocument();
      expect(unsavedEnvironmentName()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not ask when nothing was edited", async () => {
    await open("/environments");
    await userEvent.click(await screen.findByRole("button", { name: "Local" }));
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });

  it("lets a viewer read the table but not change it", async () => {
    world.data.roles[project] = "viewer";
    await open("/environments");
    await userEvent.click(await screen.findByRole("button", { name: "Local" }));
    expect(await screen.findByLabelText("Key, row 1")).toBeDisabled();
    expect(screen.getByRole("button", { name: "New environment" })).toBeDisabled();
    expect(screen.getByRole("switch")).toBeDisabled();
  });

  it("deleting another environment keeps the selection, deleting the selected one clears it", async () => {
    environments.environments.push({ id: "e2", projectId: project, name: "Prod", isProduction: true, version: 1, variables: [] });
    await open("/environments");
    await screen.findByRole("button", { name: "Local" });
    act(() => selectEnvironment(project, "e1"));
    for (const [name, selected] of [["Prod", "e1"], ["Local", null]] as const) {
      await userEvent.click(await screen.findByRole("button", { name: `More for ${name}` }));
      await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
      await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
      await closed();
      await waitFor(() => expect(screen.queryByRole("button", { name: `More for ${name}` })).toBeNull());
      expect(activeEnvironmentId(project)).toBe(selected);
    }
  });

  it("clears the selection when a teammate deletes the selected environment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await open("/environments");
      await screen.findByRole("button", { name: "Local" });
      act(() => selectEnvironment(project, "e1"));
      await screen.findByRole("button", { name: "Environment: Local" });
      await waitFor(() => expect(live.calls).toContain("start u-1"));
      environments.environments.length = 0;
      act(() => live.emitChange({ table: "environments", type: "delete", id: "e1", record: {} }));
      await act(() => vi.advanceTimersByTimeAsync(400));
      await waitFor(() => expect(activeEnvironmentId(project)).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it("refetches once when a teammate changes an environment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await open("/environments");
      await screen.findByRole("button", { name: "Local" });
      await waitFor(() => expect(live.calls).toContain("start u-1"));
      environments.environments.push({
        id: "e2",
        projectId: project,
        name: "From Omar",
        isProduction: false,
        version: 1,
        variables: [],
      });
      for (const id of ["a", "b", "c"]) act(() => live.emitChange({ table: "env_vars", type: "insert", id, record: {} }));
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(await screen.findByRole("button", { name: "From Omar" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
