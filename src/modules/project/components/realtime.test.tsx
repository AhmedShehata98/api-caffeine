import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { presenceUsers, toChange } from "../../../lib/realtime/projectRealtime";
import { queryClient } from "../../../lib/query";
import { TooltipProvider } from "../../../components/Tooltip";
import { fakeAuthRepository } from "../../../test/fakeAuth";
import { fakeBackend } from "../../../test/fakeBackend";
import { fakeRealtime } from "../../../test/fakeRealtime";
import { fakeWorkspace } from "../../../test/fakeWorkspace";
import { getSessionStore, setAuthRepositoryForTests } from "../../auth/services/instance";
import { setOrganizationRepositoryForTests } from "../../organization/services/instance";
import { useOrganizationSelection } from "../../organization/store/selection";
import { setProjectRepositoryForTests } from "../services/instance";
import { PresenceAvatars } from "./PresenceAvatars";
import { ProjectLiveHost } from "./ProjectLiveHost";
import { setOpenItem, setRealtimeFactoryForTests, subscribeProjectChanges } from "../services/realtime";
import { useProjectSelection } from "../store/selection";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");


describe("realtime payloads", () => {
  it("turns row events into changes and ignores rows without an id", () => {
    expect(toChange("collections", { eventType: "INSERT", new: { id: "c1", name: "A" }, old: {} })).toEqual({
      table: "collections",
      type: "insert",
      id: "c1",
      record: { id: "c1", name: "A" },
    });
    expect(toChange("requests", { eventType: "UPDATE", new: { id: "r1" }, old: {} })?.type).toBe("update");
    // A delete carries only the key, and no record.
    expect(toChange("requests", { eventType: "DELETE", new: {}, old: { id: "r1" } })).toEqual({
      table: "requests",
      type: "delete",
      id: "r1",
      record: {},
    });
    expect(toChange("requests", { eventType: "UPDATE", new: { id: 5 }, old: {} })).toBeNull();
  });

  it("lists each person once, sorted by name, skipping broken entries", () => {
    const users = presenceUsers({
      a: [{ user_id: "u2", name: "Omar", avatar_url: null, item: "Login" }],
      b: [
        { user_id: "u1", name: "Maya", avatar_url: "http://x/y.png", item: null },
        { user_id: "u2", name: "Omar", avatar_url: null, item: null },
        { name: "no id" },
        "junk",
      ],
    });
    expect(users).toEqual([
      { userId: "u1", name: "Maya", avatarUrl: "http://x/y.png", item: null },
      { userId: "u2", name: "Omar", avatarUrl: null, item: null },
    ]);
  });
});

describe("live host", () => {
  beforeEach(async () => {
    queryClient.clear();
    const world = fakeWorkspace();
    core.invoke.mockImplementation(fakeBackend().invoke);
    setAuthRepositoryForTests(fakeAuthRepository().repo);
    getSessionStore().getState().start();
    await waitFor(() => expect(getSessionStore().getState().session.status).toBe("ready"));
    setOrganizationRepositoryForTests(world.organizations);
    setProjectRepositoryForTests(world.projects);
    useOrganizationSelection.setState({ selectedId: null, ready: true });
    useProjectSelection.setState({ selectedId: null, ready: true });
  });

  it("joins the open project, shows the others, forwards changes and leaves on unmount", async () => {
    const fake = fakeRealtime();
    setRealtimeFactoryForTests(() => fake.realtime);
    const seen: string[] = [];
    const off = subscribeProjectChanges((c) => seen.push(`${c.type} ${c.table} ${c.id}`));
    const view = render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ProjectLiveHost />
          <PresenceAvatars />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(fake.calls).toContain("start u-1"));
    expect(screen.queryByRole("group")).not.toBeInTheDocument();

    act(() =>
      fake.emitPresence([
        { userId: "u-1", name: "Maya Lin", avatarUrl: null, item: null },
        { userId: "u-2", name: "Omar Haddad", avatarUrl: null, item: "Login" },
      ]),
    );
    // You are not listed among the others.
    expect(await screen.findByRole("group", { name: "1 other person in this project" })).toBeInTheDocument();
    expect(screen.getByText("O")).toBeInTheDocument();

    act(() => fake.emitChange({ table: "collections", type: "insert", id: "c1", record: {} }));
    expect(seen).toEqual(["insert collections c1"]);

    await setOpenItem("Get users");
    expect(fake.calls).toContain("item Get users");

    view.unmount();
    expect(fake.calls).toContain("dispose");
    off();
    setRealtimeFactoryForTests(undefined);
  });
});
