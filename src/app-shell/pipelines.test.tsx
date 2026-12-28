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
import { memoryPipelines } from "../test/fakePipelines";
import { fakeRealtime } from "../test/fakeRealtime";
import { memoryRequests, saved } from "../test/fakeRequests";
import { fakeWorkspace } from "../test/fakeWorkspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { setCollectionRepositoryForTests } from "../modules/collections/services/instance";
import { activeEnvironmentId, clearEnvironmentSelection } from "../modules/environments/environments";
import { setEnvironmentBackendForTests } from "../modules/environments/services/instance";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setPipelineRepositoryForTests } from "../modules/pipelines/services/instance";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { setRealtimeFactoryForTests } from "../modules/project/services/realtime";
import { useProjectSelection } from "../modules/project/store/selection";
import { setSavedRequestRepositoryForTests } from "../modules/requests/services/instance";
import { emptyDraft } from "../modules/requests/services/models";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { clearDrafts } from "../modules/pipelines/store/drafts";
import { clearRun } from "../modules/pipelines/store/runs";
import { confirmLeavingPipelines } from "../modules/pipelines/store/leavePrompt";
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

type Step = { id: string; name: string; requestId: string; enabled: boolean; timeoutMs?: number };

/** A stand-in for the Rust commands; their behaviour is proven by the Dart fixtures. */
function stepCommand(cmd: string, args: Record<string, unknown>): unknown {
  if (cmd === "saved_destinations") return (args["urls"] as string[]).map(() => "https://api.test");
  if (cmd === "describe_pipeline_steps") return {};
  if (cmd === "pipeline_dependents") return [];
  if (cmd === "check_pipeline") {
    const steps = (args["definition"] as { steps: Step[] }).steps;
    return steps
      .filter((s) => s.name === "Orders")
      .map((s) => ({ message: "Environment variable \"host\" is not set.", stepId: s.id, target: "timeout" }));
  }
  if (cmd !== "edit_pipeline_definition") return undefined;
  const steps = structuredClone((args["definition"] as { steps: Step[] }).steps);
  const edit = args["edit"] as { kind: string; stepId: string; newId: string; name: string; requestId: string; enabled: boolean; timeoutMs: number | null; index: number };
  const at = steps.findIndex((s) => s.id === edit.stepId);
  const step = steps[at]!;
  switch (edit.kind) {
    case "add":
      steps.push({ id: edit.stepId, name: edit.name, requestId: edit.requestId, enabled: true });
      break;
    case "remove":
      steps.splice(at, 1);
      break;
    case "replaceRequest":
      step.requestId = edit.requestId;
      break;
    case "duplicate":
      steps.splice(at + 1, 0, { ...step, id: edit.newId, name: edit.name });
      break;
    case "setEnabled":
      step.enabled = edit.enabled;
      break;
    case "setTimeout":
      if (edit.timeoutMs === null) delete step.timeoutMs;
      else step.timeoutMs = edit.timeoutMs;
      break;
    case "rename":
      step.name = edit.name;
      break;
    case "move":
      steps.splice(edit.index, 0, ...steps.splice(at, 1));
      break;
  }
  return { steps };
}
let pipelines: ReturnType<typeof memoryPipelines>;
let world: ReturnType<typeof fakeWorkspace>;

beforeEach(() => {
  clearDialogs();
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  queryClient.clear();
  const base = fakeBackend();
  core.invoke.mockImplementation(async (cmd: string, args?: Parameters<typeof base.invoke>[1]) => {
    if (cmd === "pending_request_drafts") return [];
    return stepCommand(cmd, (args ?? {}) as Record<string, unknown>) ?? base.invoke(cmd, args);
  });
  world = fakeWorkspace();
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  setConfirmProjectSwitch(async () => true);
  setCollectionRepositoryForTests(
    memoryCollections([{ id: "c1", projectId: project, name: "Shop", position: 0, version: 1 }], project).repo,
  );
  setSavedRequestRepositoryForTests(
    memoryRequests([
      saved("r1", "c1", "Login", { ...emptyDraft(), method: "POST" }),
      saved("r2", "c1", "Orders", emptyDraft()),
    ]).repo,
  );
  pipelines = memoryPipelines();
  setPipelineRepositoryForTests(pipelines);
  setEnvironmentBackendForTests(new FakeEnvironmentWorld([]).repository, new FakeEnvironmentWorld([]).secrets);
  setRealtimeFactoryForTests(() => fakeRealtime().realtime);
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
  clearDrafts();
  clearRun();
  clearEnvironmentSelection();
});

const list = () => screen.getByRole("complementary");
/** Dialogs open one render after the click, so this waits. */
const dialog = () => screen.findByRole("dialog");
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

async function open() {
  render(<App router={createAppRouter("/pipelines")} />);
  await screen.findByText("Create a pipeline to organize a sequence of requests.");
}

async function startNew() {
  await userEvent.click(within(list()).getByRole("button", { name: "Create pipeline" }));
  return dialog();
}

async function menu(name: string, item: string) {
  await userEvent.click(within(list()).getByRole("button", { name: `Actions for ${name}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function createBlank(name: string) {
  await startNew();
  const field = within(await dialog()).getByRole("textbox", { name: "Pipeline name" });
  await userEvent.clear(field);
  await userEvent.type(field, name);
  await userEvent.click(within(await dialog()).getByRole("button", { name: "Create" }));
  await closed();
}

describe("Pipelines", () => {
  it("creates a blank pipeline and selects it", async () => {
    await open();
    await createBlank("Smoke");
    expect(await screen.findByRole("heading", { name: "Smoke" })).toBeInTheDocument();
    expect(screen.getByText("This pipeline has no steps yet.")).toBeInTheDocument();
  });

  it("creates one step per chosen request, in the chosen order", async () => {
    await open();
    await startNew();
    await userEvent.selectOptions(within(await dialog()).getByRole("combobox", { name: "Start from" }), "collection");
    await userEvent.selectOptions(within(await dialog()).getByRole("combobox", { name: "Collection" }), "c1");
    await userEvent.click(within(await dialog()).getAllByRole("button", { name: "Move request down" })[0]!);
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Create" }));
    await closed();

    const steps = await screen.findByRole("list", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["01OrdersGEThttps://api.test", "02LoginPOSThttps://api.test"]);
    expect(pipelines.rows[0]?.definition).toMatchObject({
      steps: [{ requestId: "r2", kind: "http_request" }, { requestId: "r1" }],
    });
  });

  it("asks for a collection and a request before creating from one", async () => {
    await open();
    await startNew();
    await userEvent.selectOptions(within(await dialog()).getByRole("combobox", { name: "Start from" }), "collection");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Create" }));
    expect(within(await dialog()).getByRole("alert")).toHaveTextContent("Select a collection and at least one request.");
    expect(pipelines.rows).toHaveLength(0);
  });

  it("renames, and keeps the dialog open when someone else saved first", async () => {
    await open();
    await createBlank("Old");
    await menu("Old", "Rename");
    const row = pipelines.rows[0]!;
    pipelines.rows[0] = { ...row, revision: 9 };
    const field = within(await dialog()).getByRole("textbox", { name: "Pipeline name" });
    await userEvent.clear(field);
    await userEvent.type(field, "New");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Rename" }));
    expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("Reload before saving.");

    pipelines.rows[0] = row;
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Rename" }));
    await closed();
    expect(await within(list()).findByRole("button", { name: "New" })).toBeInTheDocument();
  });

  it("deletes only after confirming", async () => {
    await open();
    await createBlank("Gone");
    await menu("Gone", "Delete");
    expect(await dialog()).toHaveTextContent('Delete "Gone"? Original requests remain intact.');
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Create a pipeline to organize a sequence of requests.")).toBeInTheDocument();
    expect(pipelines.rows).toHaveLength(0);
  });
});

const rows = () =>
  within(screen.getByRole("list", { name: "Steps" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

async function addStep(name: string) {
  await userEvent.click(screen.getByRole("button", { name: "Add step" }));
  await userEvent.click(await within(await dialog()).findByRole("option", { name: new RegExp(name) }));
  await closed();
}

async function stepMenu(name: string, item: string) {
  await userEvent.click(screen.getByRole("button", { name: `Actions for step ${name}` }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}

const stored = () => (pipelines.rows[0]!.definition as { steps: Step[] }).steps;

describe("Pipeline steps", () => {
  it("adds, reorders, disables, duplicates, renames and removes", async () => {
    await open();
    await createBlank("Flow");
    await addStep("Login");
    await addStep("Orders");
    await waitFor(() => expect(rows()).toHaveLength(2));

    await stepMenu("Orders", "Move up");
    await waitFor(() => expect(stored().map((s) => s.name)).toEqual(["Orders", "Login"]));
    screen.getByRole("button", { name: /^Orders/ }).focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(() => expect(stored().map((s) => s.name)).toEqual(["Login", "Orders"]));

    await stepMenu("Login", "Disable");
    await waitFor(() => expect(stored()[0]?.enabled).toBe(false));

    await stepMenu("Login", "Duplicate step");
    await waitFor(() => expect(stored().map((s) => s.name)).toEqual(["Login", "Login copy", "Orders"]));

    await stepMenu("Orders", "Rename step");
    const field = within(await dialog()).getByRole("textbox", { name: "Step name" });
    await userEvent.clear(field);
    await userEvent.type(field, "List orders");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Rename" }));
    await closed();

    await stepMenu("Login copy", "Remove step");
    expect(await dialog()).toHaveTextContent("The original request remains intact.");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(stored().map((s) => s.name)).toEqual(["Login", "List orders"]));
  });

  it("sets a timeout and replaces the request after confirming", async () => {
    await open();
    await createBlank("Flow");
    await addStep("Login");
    await userEvent.click(await screen.findByRole("button", { name: /^Login/ }));
    const details = screen.getByRole("complementary", { name: "Step details" });

    await userEvent.click(within(details).getByRole("tab", { name: "Advanced" }));
    await userEvent.click(within(details).getByRole("button", { name: "Set step timeout" }));
    const field = within(await dialog()).getByRole("textbox", { name: /Milliseconds/ });
    await userEvent.type(field, "soon");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Save" }));
    expect(await within(await dialog()).findByRole("alert")).toHaveTextContent("whole number");
    await userEvent.clear(field);
    await userEvent.type(field, "5000");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Save" }));
    await closed();
    expect(within(details).getByText("5000 ms")).toBeInTheDocument();

    await userEvent.click(within(details).getByRole("tab", { name: "Config" }));
    await userEvent.click(within(details).getByRole("button", { name: "Replace request" }));
    await userEvent.click(await within(await dialog()).findByRole("option", { name: /Orders/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Replace" }));
    await waitFor(() => expect(stored()[0]?.requestId).toBe("r2"));
  });

  it("takes a request from the sidebar into a chosen pipeline", async () => {
    await open();
    await createBlank("Flow");
    await userEvent.click(screen.getByRole("link", { name: "Collections" }));
    await userEvent.click(await screen.findByRole("button", { name: "Expand Shop" }));
    await userEvent.click(screen.getByRole("button", { name: "More for Login" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Add to pipeline" }));
    await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Flow" }));
    await closed();
    expect(await screen.findByRole("list", { name: "Steps" })).toHaveTextContent("Login");
  });

  it("starts a pipeline from a collection in the sidebar", async () => {
    await open();
    await userEvent.click(screen.getByRole("link", { name: "Collections" }));
    await userEvent.click(await screen.findByRole("button", { name: "More for Shop" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Create pipeline" }));
    const box = await screen.findByRole("dialog", { name: "New pipeline" });
    await userEvent.click(within(box).getByRole("button", { name: "Create" }));
    await closed();
    expect(await screen.findByRole("list", { name: "Steps" })).toHaveTextContent("Orders");
    expect(stored()).toHaveLength(2);
  });
});

describe("Pipeline drafts and checks", () => {
  const refuseSaves = () => {
    const row = pipelines.rows[0]!;
    pipelines.rows[0] = { ...row, revision: row.revision + 5 };
    return () => void (pipelines.rows[0] = row);
  };

  async function flow() {
    await open();
    await createBlank("Flow");
    await addStep("Login");
    await addStep("Orders");
  }

  it("shows a change at once, and keeps it for Retry or Discard when saving fails", async () => {
    await flow();
    const restore = refuseSaves();
    await stepMenu("Orders", "Move up");
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed: Pipeline changed");
    expect(rows()[0]).toContain("Orders");
    expect(within(list()).getByLabelText("Unsaved pipeline changes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Actions for step Login" })).toBeDisabled();

    await menu("Flow", "Delete");
    expect(useToasts.getState().toasts.at(-1)?.message).toBe("Save or discard pipeline changes first.");

    restore();
    await userEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(stored().map((s) => s.name)).toEqual(["Orders", "Login"]));
    expect(await screen.findByText("Saved")).toBeInTheDocument();

    refuseSaves();
    await stepMenu("Login", "Disable");
    await userEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    expect(screen.queryByText("Disabled")).not.toBeInTheDocument();
  });

  it("asks before the session ends while a change is unsaved", async () => {
    await flow();
    await expect(confirmLeavingPipelines()).resolves.toBe(true);
    refuseSaves();
    await stepMenu("Orders", "Move up");
    await screen.findByRole("alert");

    const stay = confirmLeavingPipelines();
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Stay" }));
    await expect(stay).resolves.toBe(false);

    const leave = confirmLeavingPipelines();
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }));
    await expect(leave).resolves.toBe(true);
  });

  it("counts issues and jumps to the step that has one", async () => {
    await flow();
    expect(await screen.findByText("1 issue")).toBeInTheDocument();
    expect(screen.getByLabelText("Issues in Orders")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check pipeline" }));
    await userEvent.click(within(await dialog()).getByRole("button", { name: /Environment variable/ }));
    const details = await screen.findByRole("complementary", { name: "Step details" });
    expect(within(details).getByRole("tab", { name: "Advanced" })).toHaveAttribute("aria-selected", "true");
    expect(details).toHaveTextContent("Orders");
  });
});

const stepResult = (stepId: string, status: string) => ({
  stepId,
  status,
  failure: status === "failed" ? "httpStatus" : null,
  skipReason: null,
  durationMs: 12,
  httpStatus: status === "failed" ? 500 : null,
  sensitiveInputs: false,
  responsePreview: { text: '{"id":1}', truncated: false, containsSensitiveData: false },
  assertions: [],
  assertionsTruncated: false,
  request: null,
  schema: null,
});

type RunArgs = {
  input: { definition: { steps: Step[] } };
  onEvent: { onmessage: (event: unknown) => void };
};

describe("Pipeline runs", () => {
  async function flow(run: (args: RunArgs) => unknown) {
    const other = core.invoke.getMockImplementation()!;
    core.invoke.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "run_pipeline") return run(args as RunArgs);
      if (cmd === "sample_response_fields") return [];
      return other(cmd, args);
    });
    await open();
    await createBlank("Flow");
    await addStep("Login");
    await waitFor(() => expect(screen.getByRole("button", { name: "Run pipeline" })).toBeEnabled());
  }

  it("runs with Ctrl+Enter, opens the console on a failure and forgets results after an edit", async () => {
    await flow(({ input, onEvent }) => {
      const result = stepResult(input.definition.steps[0]!.id, "failed");
      onEvent.onmessage({ type: "step", result });
      return { status: "failed", steps: [result] };
    });
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(await screen.findByText("Pipeline failed.")).toBeInTheDocument();
    const results = screen.getByRole("region", { name: "Execution console" });
    expect(results).toHaveTextContent("0 passed · 1 failed · 0 skipped · 0 disabled");
    expect(results).toHaveTextContent("Failure: HTTP status");
    expect(results).toHaveTextContent('{"id":1}');
    expect(rows()[0]).toContain("Failed · 12 ms");

    await stepMenu("Login", "Disable");
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Execution console" })).not.toBeInTheDocument(),
    );
  });

  it("locks editing while it runs and stops on request", async () => {
    let finish: (value: unknown) => void = () => {};
    await flow(({ input }) => {
      const id = input.definition.steps[0]!.id;
      return new Promise((resolve) => {
        finish = () => resolve({ status: "cancelled", steps: [stepResult(id, "cancelled")] });
      });
    });
    await userEvent.click(screen.getByRole("button", { name: "Run pipeline" }));
    expect(await screen.findByText("Running pipeline. Editing is locked.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add step" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Actions for Flow" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(screen.getByText("Stopping pipeline. Editing is locked.")).toBeInTheDocument();
    expect(core.invoke).toHaveBeenCalledWith("cancel_pipeline", expect.anything());
    finish(undefined);
    expect(await screen.findByText("Pipeline cancelled.")).toBeInTheDocument();
  });
});

describe("Pipelines for viewers", () => {
  const flow = {
    id: "pl-x",
    projectId: project,
    name: "Flow",
    formatVersion: 1,
    revision: 1,
    definition: { steps: [{ id: "s1", name: "Login", requestId: "r1", enabled: true }] },
  };

  it("lets a viewer open and run a pipeline but not change it", async () => {
    world.data.roles[project] = "viewer";
    pipelines.rows.push(flow);
    render(<App router={createAppRouter("/pipelines")} />);
    await screen.findByText("Select a pipeline from the list or create a new one.");
    await waitFor(() => {
      for (const button of screen.getAllByRole("button", { name: "Create pipeline" })) expect(button).toBeDisabled();
    });
    await userEvent.click(within(list()).getByRole("button", { name: "Actions for Flow" }));
    for (const name of ["Rename", "Duplicate", "Delete"]) {
      expect(await screen.findByRole("menuitem", { name })).toHaveAttribute("aria-disabled", "true");
    }
    await userEvent.keyboard("{Escape}");

    await userEvent.click(within(list()).getByRole("button", { name: "Flow" }));
    expect(await screen.findByRole("button", { name: "Add step" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Actions for step Login" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /^Login/ }));
    await userEvent.keyboard("{Delete}{F2}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("switch", { name: "Step enabled" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Replace request" })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Run pipeline" })).toBeEnabled());
  });

  it.each([
    ["More for Shop", "Create pipeline"],
    ["More for Login", "Add to pipeline"],
  ])("tells a viewer instead of opening a dialog: %s, %s", async (more, item) => {
    world.data.roles[project] = "viewer";
    await open();
    await userEvent.click(screen.getByRole("link", { name: "Collections" }));
    await userEvent.click(await screen.findByRole("button", { name: "Expand Shop" }));
    await userEvent.click(screen.getByRole("button", { name: more }));
    await userEvent.click(await screen.findByRole("menuitem", { name: item }));
    expect(useToasts.getState().toasts.map((t) => t.message)).toContain("You have view-only access to this project");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

it("keeps the environment choice per project, so a switch neither blocks pipelines nor forgets it", async () => {
  const environment = (id: string, projectId: string, name: string) => ({
    id,
    projectId,
    name,
    isProduction: false,
    version: 1,
    variables: [],
  });
  const device = new FakeEnvironmentWorld([environment("e-api", "p-api", "Api local"), environment("e-web", "p-web", "Web local")]);
  setEnvironmentBackendForTests(device.repository, device.secrets);
  const definition = { steps: [{ id: "s1", name: "Login", requestId: "r1", enabled: true }] };
  pipelines.rows.push({ id: "pl-w", projectId: "p-web", name: "Web flow", formatVersion: 1, revision: 1, definition });
  useOrganizationSelection.setState({ selectedId: "o-acme", ready: true });
  useProjectSelection.setState({ selectedId: "p-api", ready: true });
  render(<App router={createAppRouter("/pipelines")} />);
  await userEvent.click(await screen.findByRole("button", { name: "Environment: No environment" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Api local" }));
  expect(await screen.findByRole("button", { name: "Environment: Api local" })).toBeInTheDocument();

  await act(() => useProjectSelection.getState().select("p-web"));
  await userEvent.click(await screen.findByRole("button", { name: "Web flow" }));
  expect(screen.getByRole("button", { name: "Environment: No environment" })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Run pipeline" })).toBeEnabled());
  expect(screen.queryByText("1 issue")).toBeNull();

  await act(() => useProjectSelection.getState().select("p-api"));
  expect(await screen.findByRole("button", { name: "Environment: Api local" })).toBeInTheDocument();

  // A teammate deletes it while another project is open: coming back must not bring the block back.
  await act(() => useProjectSelection.getState().select("p-web"));
  device.environments = device.environments.filter((e) => e.id !== "e-api");
  await act(() => queryClient.invalidateQueries({ queryKey: ["environments", "p-api"] }));
  await act(() => useProjectSelection.getState().select("p-api"));
  await waitFor(() => expect(activeEnvironmentId("p-api")).toBeNull());
});
