import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const updater = vi.hoisted(() => ({ check: vi.fn() }));
const process = vi.hoisted(() => ({ relaunch: vi.fn() }));
vi.mock("@tauri-apps/plugin-updater", () => updater);
vi.mock("@tauri-apps/plugin-process", () => process);
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "3.0.1" }));

const releaseNotes = vi.hoisted(() => ({ saveReleaseNotes: vi.fn() }));
vi.mock("../../../lib/ipc/releaseNotes", () => releaseNotes);

import { useToasts } from "../../../components/toast/toast";
import { ToastHost } from "../../../components/toast/ToastHost";
import { TooltipProvider } from "../../../components/Tooltip";
import { useSettingsStore } from "../../settings/settings";
import { checkForUpdate, useUpdates, watchUpdates } from "../store/updates";
import { UpdateIndicator, UpdatesSection } from "../updates";
import { useConnectionStore } from "../../../store/connection";

type Emit = (event: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void;

/** An update whose download the test drives by hand. */
function fakeUpdate(version = "3.0.2") {
  let finish: () => void = () => {};
  let breakOff: (error: unknown) => void = () => {};
  const events: { emit: Emit } = { emit: () => {} };
  const update = {
    version,
    body: "### Changes\n\n- Faster.\n",
    download: vi.fn((onEvent: Emit) => {
      events.emit = onEvent;
      return new Promise<void>((resolve, reject) => {
        finish = resolve;
        breakOff = reject;
      });
    }),
    install: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  return {
    update,
    start: (contentLength?: number) => act(async () => events.emit({ event: "Started", data: { contentLength } })),
    chunk: (chunkLength: number) => act(async () => events.emit({ event: "Progress", data: { chunkLength } })),
    finish: () => act(async () => finish()),
    breakOff: (error: unknown) => act(async () => breakOff(error)),
  };
}

const status = () => useUpdates.getState().state.status;

function show(confirmLeaving = vi.fn(async () => true)) {
  render(
    <TooltipProvider>
      <UpdateIndicator confirmLeaving={confirmLeaving} />
      <ToastHost />
    </TooltipProvider>,
  );
  return confirmLeaving;
}

async function showReady(confirmLeaving?: Parameters<typeof show>[0]) {
  const fake = fakeUpdate();
  updater.check.mockResolvedValue(fake.update);
  const confirm = show(confirmLeaving);
  await act(async () => void checkForUpdate());
  await fake.finish();
  return { ...fake, confirm, button: screen.getByRole("button", { name: "Update to v3.0.2" }) };
}

beforeEach(() => {
  updater.check.mockReset().mockResolvedValue(null);
  process.relaunch.mockReset().mockResolvedValue(undefined);
  releaseNotes.saveReleaseNotes.mockReset().mockResolvedValue({ ok: true, value: undefined });
  vi.spyOn(console, "error").mockImplementation(() => {});
  useUpdates.setState({ state: { status: "idle" } });
  useToasts.setState({ toasts: [] });
  useSettingsStore.setState((s) => ({ loaded: true, settings: { ...s.settings, proxyUrl: null } }));
  useConnectionStore.setState({ networkOnline: true });
});
afterEach(() => vi.useRealTimers());

describe("update indicator", () => {
  it("shows nothing without an update", async () => {
    show();
    await act(() => checkForUpdate());
    expect(status()).toBe("idle");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the download progress, with the version in the tooltip", async () => {
    const fake = fakeUpdate();
    updater.check.mockResolvedValue(fake.update);
    show();
    await act(async () => void checkForUpdate());
    const ring = screen.getByRole("progressbar", { name: "Downloading v3.0.2" });
    expect(ring).not.toHaveAttribute("aria-valuenow");
    await fake.start(200);
    await fake.chunk(85);
    expect(ring).toHaveAttribute("aria-valuenow", "42");
    expect(ring).toHaveTextContent("42");
    await userEvent.tab();
    expect(ring).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Downloading v3.0.2 · 42%");
  });

  it("keeps the ring without a percent when the size is unknown", async () => {
    const fake = fakeUpdate();
    updater.check.mockResolvedValue(fake.update);
    show();
    await act(async () => void checkForUpdate());
    await fake.start();
    await fake.chunk(85);
    expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
  });

  it("turns into a button that installs and restarts, with the version in the tooltip", async () => {
    const { button, update } = await showReady();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    await userEvent.hover(button);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Update to v3.0.2");
    expect(update.install).not.toHaveBeenCalled();
    await userEvent.click(button);
    expect(update.install).toHaveBeenCalledOnce();
    expect(process.relaunch).toHaveBeenCalledOnce();
    expect(screen.getByRole("progressbar", { name: "Installing v3.0.2" })).toBeInTheDocument();
  });

  it("keeps the release notes before installing, and installs even if that fails", async () => {
    const { button, update } = await showReady();
    releaseNotes.saveReleaseNotes.mockImplementation(async () => {
      expect(update.install).not.toHaveBeenCalled();
      return { ok: false, failure: { kind: "storage", message: "Disk full" } };
    });
    await userEvent.click(button);
    expect(releaseNotes.saveReleaseNotes).toHaveBeenCalledWith({ version: "3.0.2", notes: "### Changes\n\n- Faster." });
    expect(update.install).toHaveBeenCalledOnce();
  });

  it("does not install when the user keeps their unsaved work", async () => {
    const { button, update, confirm } = await showReady(vi.fn(async () => false));
    await userEvent.click(button);
    expect(confirm).toHaveBeenCalledOnce();
    expect(update.install).not.toHaveBeenCalled();
    expect(status()).toBe("ready");
  });

  it("says when installing fails, and can be tried again", async () => {
    const { button, update } = await showReady();
    update.install.mockRejectedValueOnce("Access is denied");
    await userEvent.click(button);
    expect(await screen.findByText("Could not install the update. Please try again.")).toBeInTheDocument();
    expect(process.relaunch).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Update to v3.0.2" }));
    expect(process.relaunch).toHaveBeenCalledOnce();
  });

  it("only restarts when the restart failed after installing", async () => {
    const { button, update } = await showReady();
    process.relaunch.mockRejectedValueOnce("no");
    await userEvent.click(button);
    expect(await screen.findByText("The update is installed. Close and open the app to use it.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Update to v3.0.2" }));
    expect(update.install).toHaveBeenCalledOnce();
    expect(process.relaunch).toHaveBeenCalledTimes(2);
  });
});

describe("updates in settings", () => {
  const open = async (confirmLeaving = vi.fn(async () => true)) => {
    render(<UpdatesSection confirmLeaving={confirmLeaving} />);
    expect(await screen.findByText("API Caffeine v3.0.1")).toBeInTheDocument();
  };
  const check = () => userEvent.click(screen.getByRole("button", { name: "Check for updates" }));

  it("says when this is the newest version", async () => {
    await open();
    await check();
    expect(await screen.findByText("You have the latest version.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeEnabled();
  });

  it("says when the check fails, and when this build cannot update itself", async () => {
    await open();
    updater.check.mockRejectedValueOnce("404");
    await check();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not check for updates.");
    updater.check.mockRejectedValueOnce(
      'None of the fallback platforms `["linux-x86_64"]` were found in the response `platforms` object',
    );
    await check();
    expect(await screen.findByText(/this build cannot update itself/)).toBeInTheDocument();
  });

  it("follows the download, then installs", async () => {
    const fake = fakeUpdate();
    updater.check.mockResolvedValue(fake.update);
    await open();
    await check();
    expect(screen.getByRole("button", { name: "Check for updates" })).toBeDisabled();
    await fake.start(200);
    await fake.chunk(85);
    expect(screen.getByText("Downloading v3.0.2 · 42%")).toBeInTheDocument();
    await fake.finish();
    expect(screen.getByText("v3.0.2 is ready to install.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Install and restart" }));
    expect(fake.update.install).toHaveBeenCalledOnce();
  });
});

describe("update checks", () => {
  it("uses the proxy setting", async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, proxyUrl: "http://proxy.local:8080" } }));
    await checkForUpdate();
    expect(updater.check).toHaveBeenCalledWith(expect.objectContaining({ proxy: "http://proxy.local:8080" }));
  });

  it("runs one at a time, and not once an update is ready", async () => {
    const fake = fakeUpdate();
    updater.check.mockResolvedValue(fake.update);
    await act(async () => void checkForUpdate());
    await checkForUpdate();
    await fake.finish();
    expect(status()).toBe("ready");
    await checkForUpdate();
    expect(updater.check).toHaveBeenCalledOnce();
  });

  it("tries again after a failed check or download", async () => {
    updater.check.mockRejectedValueOnce("404");
    await checkForUpdate();
    expect(status()).toBe("idle");
    const fake = fakeUpdate();
    updater.check.mockResolvedValue(fake.update);
    await act(async () => void checkForUpdate());
    await fake.breakOff("connection lost");
    expect(status()).toBe("idle");
    expect(fake.update.close).toHaveBeenCalledOnce();
    await act(async () => void checkForUpdate());
    expect(status()).toBe("downloading");
  });

  it("starts when the settings are known, waits while offline and repeats every hour", async () => {
    vi.useFakeTimers();
    useSettingsStore.setState({ loaded: false });
    const stop = watchUpdates();
    expect(updater.check).not.toHaveBeenCalled();
    useSettingsStore.setState({ loaded: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.check).toHaveBeenCalledTimes(1);

    useConnectionStore.setState({ networkOnline: false });
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(updater.check).toHaveBeenCalledTimes(1);
    useConnectionStore.setState({ networkOnline: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.check).toHaveBeenCalledTimes(2);

    stop();
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(updater.check).toHaveBeenCalledTimes(2);
  });
});
