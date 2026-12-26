import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "../../../lib/query";
import { setConfirmProjectSwitch, setProjectSelector } from "../../../lib/workspace";
import { fakeAuthRepository } from "../../../test/fakeAuth";
import { fakeBackend } from "../../../test/fakeBackend";
import { fakeWorkspace } from "../../../test/fakeWorkspace";
import { getSessionStore, setAuthRepositoryForTests } from "../../auth/services/instance";
import { setAuditRepositoryForTests } from "../../audit/services/instance";
import { setProjectRepositoryForTests } from "../../project/services/instance";
import { projectController } from "../../project/services/controller";
import { useCanEdit } from "../../project/hooks/useCanEdit";
import { useCurrentProject } from "../../project/hooks/useCurrentProject";
import { useProjectSelection } from "../../project/store/selection";
import { setTeamRepositoryForTests } from "../../team/services/instance";
import { organizationController } from "../services/controller";
import { setOrganizationRepositoryForTests } from "../services/instance";
import { useCurrentOrganization } from "./useCurrentOrganization";
import { useOrganizationSelection } from "../store/selection";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

let world: ReturnType<typeof fakeWorkspace>;
let backend: ReturnType<typeof fakeBackend>;
let selectedProjects: (string | null)[];

beforeEach(async () => {
  queryClient.clear();
  world = fakeWorkspace();
  backend = fakeBackend();
  core.invoke.mockImplementation(backend.invoke);
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  getSessionStore().getState().start();
  await waitFor(() => expect(getSessionStore().getState().session.status).toBe("ready"));
  setOrganizationRepositoryForTests(world.organizations);
  setProjectRepositoryForTests(world.projects);
  setTeamRepositoryForTests(world.teams);
  setAuditRepositoryForTests(world.audit);
  selectedProjects = [];
  setProjectSelector(async (id) => {
    selectedProjects.push(id);
    await useProjectSelection.getState().select(id);
  });
  setConfirmProjectSwitch(async () => true);
  useOrganizationSelection.setState({ selectedId: null, ready: false });
  useProjectSelection.setState({ selectedId: null, ready: false });
  await useOrganizationSelection.getState().load();
  await useProjectSelection.getState().load();
});

describe("current organization and project", () => {
  it("falls back to the first organization and its first project", async () => {
    const org = renderHook(() => useCurrentOrganization(), { wrapper });
    await waitFor(() => expect(org.result.current.membership?.organization.id).toBe("o-personal"));
    const project = renderHook(() => useCurrentProject(), { wrapper });
    await waitFor(() => expect(project.result.current.data?.id).toBe("p-personal"));
  });

  it("restores what was open last time", async () => {
    backend.selection.organizationId = "o-acme";
    backend.selection.projectId = "p-web";
    useOrganizationSelection.setState({ selectedId: null, ready: false });
    useProjectSelection.setState({ selectedId: null, ready: false });
    await useOrganizationSelection.getState().load();
    await useProjectSelection.getState().load();
    const org = renderHook(() => useCurrentOrganization(), { wrapper });
    const project = renderHook(() => useCurrentProject(), { wrapper });
    await waitFor(() => expect(org.result.current.membership?.organization.name).toBe("Acme"));
    await waitFor(() => expect(project.result.current.data?.name).toBe("Web"));
  });

  it("ignores a remembered organization that is gone", async () => {
    await useOrganizationSelection.getState().select("o-deleted");
    const org = renderHook(() => useCurrentOrganization(), { wrapper });
    await waitFor(() => expect(org.result.current.membership?.organization.id).toBe("o-personal"));
  });

  it("allows editing while the role loads, and for editors; not for viewers", async () => {
    const edit = renderHook(() => useCanEdit(), { wrapper });
    expect(edit.result.current).toBe(true);
    await waitFor(() => expect(world.data.roles["p-personal"]).toBe("editor"));
    world.data.roles["p-personal"] = "viewer";
    queryClient.clear();
    const viewer = renderHook(() => useCanEdit(), { wrapper });
    await waitFor(() => expect(viewer.result.current).toBe(false));
  });
});

describe("organization controller", () => {
  it("creating selects the new organization, opens its default project and remembers it", async () => {
    const result = await organizationController.create("  Beta Co  ");
    expect(result.ok).toBe(true);
    const id = result.ok ? result.value.id : "";
    expect(useOrganizationSelection.getState().selectedId).toBe(id);
    expect(selectedProjects).toEqual([null]);
    expect(backend.selection.organizationId).toBe(id);
    expect(world.data.log).toContain("create Beta Co");
  });

  it("rejects a blank name without calling the server", async () => {
    const result = await organizationController.create("   ");
    expect(result).toMatchObject({ ok: false, failure: { message: "Organization name is required." } });
    expect(world.data.log).toEqual([]);
  });

  it("switching asks tabs first and stays put when they say no", async () => {
    setConfirmProjectSwitch(async () => false);
    expect(await organizationController.switchTo("o-acme")).toBe(false);
    expect(useOrganizationSelection.getState().selectedId).toBeNull();
    setConfirmProjectSwitch(async () => true);
    expect(await organizationController.switchTo("o-acme")).toBe(true);
    expect(useOrganizationSelection.getState().selectedId).toBe("o-acme");
    expect(selectedProjects).toEqual([null]);
  });

  it("deleting clears the selection; restoring brings it back to the list", async () => {
    await useOrganizationSelection.getState().select("o-acme");
    const acme = world.data.orgs[1]!.organization;
    expect((await organizationController.softDelete(acme, "wrong")).ok).toBe(false);
    expect(useOrganizationSelection.getState().selectedId).toBe("o-acme");
    expect((await organizationController.softDelete(acme, " Acme ")).ok).toBe(true);
    expect(useOrganizationSelection.getState().selectedId).toBeNull();
    expect(backend.selection.organizationId).toBeNull();
    expect((await organizationController.restore("o-acme")).ok).toBe(true);
  });

  it("accepting an invitation opens its organization and project", async () => {
    const result = await organizationController.accept("api-caffeine://invite/tok-abcdefghijklmnop");
    expect(result.ok).toBe(true);
    expect(useOrganizationSelection.getState().selectedId).toBe("o-acme");
    expect(selectedProjects).toEqual(["p-api"]);
  });

  it("refuses text that is not an invitation link", async () => {
    expect(await organizationController.preview("hello")).toMatchObject({
      ok: false,
      failure: { message: "Paste the invitation link you were sent." },
    });
  });

  it("changes a member's role", async () => {
    expect((await organizationController.changeRole("o-acme", "u-2", "admin")).ok).toBe(true);
    expect(world.data.members["o-acme"]?.find((m) => m.userId === "u-2")?.role).toBe("admin");
  });
});

describe("project controller", () => {
  it("opens another project only after tabs agree", async () => {
    setConfirmProjectSwitch(async () => false);
    expect(await projectController.open("p-web", "p-api")).toBe(false);
    expect(useProjectSelection.getState().selectedId).toBeNull();
    setConfirmProjectSwitch(async () => true);
    expect(await projectController.open("p-web", "p-api")).toBe(true);
    expect(useProjectSelection.getState().selectedId).toBe("p-web");
    expect(backend.selection.projectId).toBe("p-web");
  });

  it("does not ask when the project is already open", async () => {
    const ask = vi.fn(async () => false);
    setConfirmProjectSwitch(ask);
    expect(await projectController.open("p-api", "p-api")).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("validates names, and leaving forgets the selection", async () => {
    expect(await projectController.create("o-acme", "")).toMatchObject({
      ok: false,
      failure: { message: "Project name is required." },
    });
    await useProjectSelection.getState().select("p-api");
    const project = world.data.projects.find((p) => p.id === "p-api")!;
    expect((await projectController.leave(project)).ok).toBe(true);
    expect(useProjectSelection.getState().selectedId).toBeNull();
    await act(async () => {});
  });
});
