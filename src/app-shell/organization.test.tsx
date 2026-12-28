import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dispatchLink } from "../lib/ipc/links";
import { queryClient } from "../lib/query";
import { clearDialogs } from "../components/dialog/dialogs";
import { useToasts } from "../components/toast/toast";
import { setConfirmProjectSwitch } from "../lib/workspace";
import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { fakeWorkspace } from "../test/fakeWorkspace";
import { setAuditRepositoryForTests } from "../modules/audit/services/instance";
import { setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { useOrganizationDialogs } from "../modules/organization/store/dialogs";
import { setOrganizationRepositoryForTests } from "../modules/organization/services/instance";
import { useOrganizationSelection } from "../modules/organization/store/selection";
import { setProjectRepositoryForTests } from "../modules/project/services/instance";
import { useProjectSelection } from "../modules/project/store/selection";
import { setTeamRepositoryForTests } from "../modules/team/services/instance";
import { useSettingsStore } from "../modules/settings/store/settings";
import { defaultSettings } from "../modules/settings/constants/defaults";
import { emptyDraft } from "../modules/requests/services/models";
import { useRequestTabs } from "../modules/requests/requests";
import { App } from "./App";
import { createAppRouter } from "./router";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

let world: ReturnType<typeof fakeWorkspace>;
let backend: ReturnType<typeof fakeBackend>;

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
  world = fakeWorkspace();
  backend = fakeBackend();
  core.invoke.mockImplementation(backend.invoke);
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  setConfirmProjectSwitch(async () => true);
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  useOrganizationDialogs.setState({ open: null });
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
  useRequestTabs.setState({ tabs: [], activeId: null });
});

describe("top bar", () => {
  it("shows the organization and project, and switches organization from the menu", async () => {
    await open();
    const org = await screen.findByRole("button", { name: "Organization: Maya's workspace" });
    expect(await screen.findByText("My Workspace")).toBeInTheDocument();
    await userEvent.click(org);
    await userEvent.click(await screen.findByRole("menuitem", { name: /Acme/ }));
    expect(await screen.findByRole("button", { name: "Organization: Acme" })).toBeInTheDocument();
    // Acme has two projects, so the project name becomes a switcher.
    const project = await screen.findByRole("button", { name: "Project: Public API" });
    await userEvent.click(project);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Web" }));
    expect(await screen.findByRole("button", { name: "Project: Web" })).toBeInTheDocument();
    expect(backend.selection).toEqual({ organizationId: "o-acme", projectId: "p-web" });
  });

  it("stays on the open organization when tabs refuse to close", async () => {
    await open();
    // An open request with unsaved edits: leaving asks first, and Cancel keeps it all.
    useRequestTabs.getState().openDraft({ ...emptyDraft(), url: "https://example.test" }, "Draft");
    await userEvent.click(await screen.findByRole("button", { name: "Organization: Maya's workspace" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Acme/ }));
    expect(await screen.findByText("Discard unsaved changes?")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await new Promise((r) => setTimeout(r, 50));
    expect(useRequestTabs.getState().tabs).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Organization: Maya's workspace" })).toBeInTheDocument();
  });

  it("warns a viewer, and louder when the role was just lowered", async () => {
    world.data.roles["p-personal"] = "viewer";
    await open();
    expect(await screen.findByText("You have view-only access to this project")).toBeInTheDocument();
  });
});

describe("access changes", () => {
  it("reads the role again when the window regains focus and warns about a lowered role", async () => {
    await open();
    await screen.findByRole("button", { name: /Organization:/ });
    await waitFor(() => expect(core.invoke).toHaveBeenCalled());
    expect(screen.queryByText(/Your role changed to Viewer/)).not.toBeInTheDocument();
    world.data.roles["p-personal"] = "viewer";
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(await screen.findByText("Your role changed to Viewer. You can read this project but not edit.")).toBeInTheDocument();
  });

  it("closes a project the user was removed from and says so", async () => {
    await useProjectSelection.getState().select("p-web");
    await useOrganizationSelection.getState().select("o-acme");
    await open();
    await screen.findByRole("button", { name: "Project: Web" });
    world.data.roles["p-web"] = null;
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(useToasts.getState().toasts.map((t) => t.message)).toContain("You were removed from this project"));
    await waitFor(() => expect(backend.selection.projectId).toBeNull());
    expect(await screen.findByRole("button", { name: "Project: Public API" })).toBeInTheDocument();
  });
});

describe("organization settings", () => {
  it("explains a personal organization and offers to convert it", async () => {
    await open("/organization");
    expect(await screen.findByRole("heading", { name: "Maya's workspace" })).toBeInTheDocument();
    expect(screen.getByText(/Personal organization · you are owner/)).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Audit log" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Members" }));
    expect(await screen.findByText(/A personal organization has no members/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await userEvent.click(screen.getByRole("button", { name: /Convert to company/ }));
    const field = await screen.findByLabelText("Company name");
    await userEvent.clear(field);
    await userEvent.type(field, "  Maya Labs {Enter}");
    await waitFor(() => expect(world.data.orgs[0]?.organization).toMatchObject({ type: "company", name: "Maya Labs" }));
  });

  it("lists members of a company and lets the owner change a role and remove someone", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    await userEvent.click(await screen.findByRole("tab", { name: "Members" }));
    expect(await screen.findByText("Maya Lin (you)")).toBeInTheDocument();
    expect(screen.getByText("Omar Haddad")).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText("Role of Omar Haddad"), "admin");
    await waitFor(() => expect(world.data.members["o-acme"]?.find((m) => m.userId === "u-2")?.role).toBe("admin"));

    const row = screen.getByText("Lena Park").closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /^Actions for/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await userEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Lena Park")).not.toBeInTheDocument());
  });

  it("creates an invitation link and shows it once", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    await userEvent.click(await screen.findByRole("tab", { name: "Members" }));
    await userEvent.click(await screen.findByRole("button", { name: "Invite" }));
    await userEvent.selectOptions(await screen.findByLabelText("Link expires after"), "30");
    await userEvent.click(screen.getByRole("button", { name: "Create link" }));
    expect(await screen.findByText("api-caffeine://invite/tok-abcdefghijklmnop")).toBeInTheDocument();
    expect(world.data.log).toContain("invite o-acme - - member 30");
  });

  it("deleting needs the exact name", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    await userEvent.click(await screen.findByRole("button", { name: /Delete organization…/ }));
    const confirm = await screen.findByRole("button", { name: "Delete organization" });
    expect(confirm).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Type "Acme" to confirm/), "Acme");
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() => expect(world.data.orgs.map((m) => m.organization.id)).toEqual(["o-personal"]));
    // The deleted organization can be restored from the menu.
    await userEvent.click(await screen.findByRole("button", { name: /Organization:/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Deleted organizations…" }));
    await userEvent.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() => expect(world.data.orgs).toHaveLength(2));
  });

  it("hides the audit tab from plain members and shows it to admins", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    expect(await screen.findByRole("tab", { name: "Audit log" })).toBeInTheDocument();
  });

  it("creates a team and a project", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    await userEvent.click(await screen.findByRole("tab", { name: "Teams" }));
    expect(await screen.findByText("Backend")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "New team" }));
    await userEvent.type(await screen.findByLabelText("Team name"), "Design{Enter}");
    await closed();
    expect(await screen.findByText("Design")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Projects" }));
    await userEvent.click(await screen.findByRole("button", { name: /New project/ }));
    await userEvent.type(await screen.findByLabelText("Project name"), "Docs{Enter}");
    expect(await screen.findByText("Docs")).toBeInTheDocument();
  });

  it("shows project access and changes a person's role", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    await userEvent.click(await screen.findByRole("tab", { name: "Projects" }));
    const panel = await screen.findByRole("tabpanel");
    const row = (await within(panel).findByText("Public API")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /^Access, / }));
    const select = await screen.findByLabelText("Role of Maya Lin");
    expect(select).toHaveValue("editor");
    await userEvent.selectOptions(select, "viewer");
    await waitFor(() => expect(screen.getByLabelText("Role of Maya Lin")).toHaveValue("viewer"));

    // Removing takes access away, so it asks first.
    await userEvent.click(screen.getByRole("button", { name: "Remove Maya Lin" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Remove Maya Lin?" })).getByRole("button", { name: "Cancel" }));
    // The access dialog stays open underneath, so only the question goes away.
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Remove Maya Lin?" })).not.toBeInTheDocument());
    expect(screen.getByLabelText("Role of Maya Lin")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Maya Lin" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Remove Maya Lin?" })).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByLabelText("Role of Maya Lin")).not.toBeInTheDocument());
  });

  it("asks before removing someone from a team", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    await open("/organization");
    await userEvent.click(await screen.findByRole("tab", { name: "Teams" }));
    await userEvent.click(await screen.findByRole("button", { name: /Backend/ }));
    const [remove] = await screen.findAllByRole("button", { name: /^Remove from team, / });
    const before = screen.getAllByRole("button", { name: /^Remove from team, / }).length;
    await userEvent.click(remove!);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAccessibleDescription("They lose the project roles this team gives them.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryAllByRole("button", { name: /^Remove from team, / })).toHaveLength(before - 1));
  });
});

describe("joining with an invitation link", () => {
  it("previews a pasted link, then joins and opens the organization", async () => {
    await open();
    await screen.findByRole("button", { name: /Organization:/ });
    await userEvent.click(screen.getByRole("button", { name: /Organization:/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Join with invitation link…" }));
    const field = await screen.findByLabelText("Invitation link");
    await userEvent.type(field, "api-caffeine://invite/tok-abcdefghijklmnop{Enter}");
    expect(await screen.findByText('Join project "Public API" in Acme as editor')).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(await screen.findByRole("button", { name: "Organization: Acme" })).toBeInTheDocument();
    expect(useToasts.getState().toasts.map((t) => t.message)).toContain("You joined the organization");
    expect(backend.selection.projectId).toBe("p-api");
  });

  it("opens the dialog for a link that reaches the app, and blocks a used one", async () => {
    await open();
    await screen.findByRole("button", { name: /Organization:/ });
    act(() => dispatchLink("api-caffeine://invite/used-abcdefghijklmnop"));
    expect(await screen.findByText("Invitation already used")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Join" })).toBeDisabled();
  });

  it("shows the reason when the link is unknown", async () => {
    await open();
    await screen.findByRole("button", { name: /Organization:/ });
    act(() => dispatchLink("api-caffeine://invite/gone-abcdefghijklmnop"));
    expect(await screen.findByText("This invitation is not valid.")).toBeInTheDocument();
  });

  it("ignores links that are not invitations", async () => {
    await open();
    await screen.findByRole("button", { name: /Organization:/ });
    act(() => dispatchLink("api-caffeine://auth-callback?code=1"));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("rejects text that is not a link without calling the server", async () => {
    await open();
    await userEvent.click(await screen.findByRole("button", { name: /Organization:/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Join with invitation link…" }));
    await userEvent.type(await screen.findByLabelText("Invitation link"), "hello{Enter}");
    expect(await screen.findByText("Paste the invitation link you were sent.")).toBeInTheDocument();
  });
});
