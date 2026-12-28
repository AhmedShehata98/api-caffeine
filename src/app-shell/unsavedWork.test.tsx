import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DialogHost } from "../components/dialog/DialogHost";
import { confirmAccountChange, confirmProjectSwitch } from "../lib/workspace";
import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { getSessionStore, setAuthRepositoryForTests } from "../modules/auth/services/instance";
import { editVariables } from "../modules/environments/store/edits";
import { discardEnvironmentEdits, unsavedEnvironmentName } from "../modules/environments/environments";
import { useDrafts } from "../modules/pipelines/store/drafts";
import { useRequestTabs } from "../modules/requests/requests";
import { onCloseRequested } from "./closeGuard";
import { wireWorkspace } from "./wiring";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ destroy: vi.fn() }) }));

const local = { id: "e1", projectId: "p1", name: "Local", isProduction: false, version: 1, variables: [] };
const tabs = () => useRequestTabs.getState().tabs.length;

function editRequest() {
  useRequestTabs.getState().openNew();
  useRequestTabs.getState().editActive((draft) => ({ ...draft, url: "https://api.test" }));
}

async function answer(button: "Cancel" | "Discard", message: string) {
  const dialog = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
  expect(within(dialog).getByText(message)).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: button }));
}

/** Starts asking without waiting for the answer: a pending act would hold back the dialog. */
function start(leave: () => Promise<boolean>) {
  let left!: Promise<boolean>;
  act(() => {
    left = leave();
  });
  return { left };
}

let unwire = () => {};

beforeEach(() => {
  core.invoke.mockImplementation(fakeBackend().invoke);
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  useRequestTabs.getState().closeAll();
  discardEnvironmentEdits();
  useDrafts.setState({ openEditors: 0 });
  unwire = wireWorkspace();
  render(<DialogHost />);
});
afterEach(() => unwire());

const close = async () => {
  const destroy = vi.fn(async () => {});
  await onCloseRequested({ preventDefault: vi.fn() }, undefined, destroy);
  return destroy.mock.calls.length === 1;
};

const both = '1 request and the environment "Local" have unsaved changes that will be lost.';

describe.each([
  ["switching project", confirmProjectSwitch, `Open requests close when you leave this project. ${both}`],
  ["signing out", confirmAccountChange, both],
  ["closing the window", close, both],
])("%s", (_name, leave, message) => {
  it("asks about requests and environments; Cancel keeps both", async () => {
    editRequest();
    editVariables(local, []);
    const { left } = start(leave);
    await answer("Cancel", message);
    expect(await left).toBe(false);
    expect(tabs()).toBe(1);
    expect(unsavedEnvironmentName()).toBe("Local");
  });

  it("goes on after Discard", async () => {
    editRequest();
    editVariables(local, []);
    const { left } = start(leave);
    await answer("Discard", message);
    expect(await left).toBe(true);
  });

  it("asks about an environment alone", async () => {
    editVariables(local, []);
    const { left } = start(leave);
    await answer("Cancel", 'The environment "Local" has unsaved changes that will be lost.');
    expect(await left).toBe(false);
  });

  it("does not ask when nothing is unsaved", async () => {
    expect(await leave()).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

it("a confirmed switch closes the requests and drops the environment edits", async () => {
  editRequest();
  editVariables(local, []);
  const { left } = start(confirmProjectSwitch);
  await answer("Discard", `Open requests close when you leave this project. ${both}`);
  await left;
  expect(tabs()).toBe(0);
  expect(unsavedEnvironmentName()).toBeNull();
});

it("a session that ended drops environment edits, so the next account never sees them", () => {
  editVariables(local, []);
  const store = getSessionStore();
  const session = store.getState().session;
  act(() => store.setState({ session: { ...session, user: { ...session.user, id: "someone-else" } as never } }));
  expect(unsavedEnvironmentName()).toBeNull();
});
