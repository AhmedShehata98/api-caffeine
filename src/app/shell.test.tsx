import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeAuthRepository } from "../test/fakeAuth";
import { fakeBackend } from "../test/fakeBackend";
import { setAuthRepositoryForTests } from "../modules/auth/session";
import { defaultSettings, useSettingsStore } from "../modules/settings/store";
import { useToasts } from "../lib/ui/toast";
import { App } from "./App";
import { createAppRouter } from "./router";

const core = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => core);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

async function open(path: string = "/collections", initial = {}) {
  const backend = fakeBackend(initial);
  core.invoke.mockImplementation(backend.invoke);
  render(<App router={createAppRouter(path)} />);
  await screen.findByRole("navigation", { name: "Sections" });
  return backend;
}

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "test-key");
  setAuthRepositoryForTests(fakeAuthRepository().repo);
  useSettingsStore.setState({ settings: defaultSettings, loaded: false });
  useToasts.setState({ toasts: [] });
  document.documentElement.dataset.theme = "dark";
});

describe("shell", () => {
  it("shows the five sections and the welcome screen", async () => {
    await open();
    for (const name of ["Collections", "Environments", "Pipelines", "MCP Lab", "Settings"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("heading", { name: "Welcome to API Caffeine" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Collections" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(screen.getByText("Proxy: Off")).toBeInTheDocument();
  });

  it("navigates between sections", async () => {
    await open();
    await userEvent.click(screen.getByRole("link", { name: "Pipelines" }));
    // No project in this test, so the screen is still loading.
    expect(await screen.findByText("Loading pipelines…")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
  });

  it("applies the stored theme and toggles it from the rail", async () => {
    const backend = await open("/collections", { themeMode: "light" });
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
    await userEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
    expect(backend.stored.themeMode).toBe("dark");
  });

  it("shows the proxy host in the status bar", async () => {
    await open("/collections", { proxyUrl: "http://proxy.local:8080" });
    expect(await screen.findByText("Proxy: proxy.local")).toBeInTheDocument();
  });

  it("toggles the pane layout from the status bar", async () => {
    const backend = await open();
    const [button] = screen.getAllByRole("button", { name: "Show panes side by side" });
    await userEvent.click(button!);
    await waitFor(() => expect(backend.stored.stackedLayout).toBe(false));
    expect(screen.getAllByRole("button", { name: "Stack the panes" }).length).toBeGreaterThan(0);
  });
});

describe("settings screen", () => {
  it("rejects an out-of-range timeout, shows the message under the field and keeps what was typed", async () => {
    const backend = await open("/settings");
    const field = await screen.findByLabelText("Timeout (seconds)");
    await userEvent.clear(field);
    await userEvent.type(field, "0{Enter}");
    expect(await screen.findByText("Timeout must be between 1 and 300 seconds.")).toBeInTheDocument();
    expect(field).toHaveValue("0");
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription("Timeout must be between 1 and 300 seconds.");
    expect(backend.stored.timeoutSeconds).toBe(30);
  });

  it("rejects text that is not a whole number without calling Rust", async () => {
    const backend = await open("/settings");
    const field = await screen.findByLabelText("Timeout (seconds)");
    await userEvent.clear(field);
    await userEvent.type(field, "abc{Enter}");
    expect(await screen.findByText("Timeout must be a whole number of seconds.")).toBeInTheDocument();
    expect(backend.calls.filter((c) => c.cmd === "update_settings")).toHaveLength(0);
    expect(field).toHaveValue("abc");
  });

  it("stores a valid timeout on Enter", async () => {
    const backend = await open("/settings");
    const field = await screen.findByLabelText("Timeout (seconds)");
    await userEvent.clear(field);
    await userEvent.type(field, "60{Enter}");
    await waitFor(() => expect(backend.stored.timeoutSeconds).toBe(60));
  });

  it("changes the theme and redirects setting at once", async () => {
    const backend = await open("/settings");
    await userEvent.click(await screen.findByRole("radio", { name: "Light" }));
    await waitFor(() => expect(backend.stored.themeMode).toBe("light"));
    await userEvent.click(screen.getByRole("switch", { name: "Follow redirects" }));
    await waitFor(() => expect(backend.stored.followRedirects).toBe(false));
  });

  it("shows the proxy field only while the proxy is on, and turning it off clears it", async () => {
    const backend = await open("/settings", { proxyUrl: "http://h:1" });
    expect(await screen.findByLabelText("Proxy URL")).toHaveValue("http://h:1");
    await userEvent.click(screen.getByRole("switch", { name: "Use a proxy" }));
    await waitFor(() => expect(backend.stored.proxyUrl).toBeNull());
    expect(screen.queryByLabelText("Proxy URL")).not.toBeInTheDocument();
  });
});
