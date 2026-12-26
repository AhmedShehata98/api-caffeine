import { create } from "zustand";

import type { Result } from "../../../lib/ipc/result";
import { ok } from "../../../lib/ipc/result";
import { saveReleaseNotes } from "../../../lib/ipc/releaseNotes";
import { findUpdate, type AvailableUpdate, type DownloadProgress } from "../../../lib/ipc/updater";
import { useSettingsStore } from "../../settings/settings";
import { useConnectionStore } from "../../../store/connection";

export type UpdateState =
  /** `last` is how the previous check ended: a failure message, or null when this is the newest version. */
  | { status: "idle"; last?: string | null }
  | { status: "checking" }
  | { status: "downloading"; version: string; progress: DownloadProgress }
  | { status: "ready"; version: string; update: AvailableUpdate }
  | { status: "installing"; version: string };

export const useUpdates = create<{ state: UpdateState }>(() => ({ state: { status: "idle" } }));

const setState = (state: UpdateState) => useUpdates.setState({ state });

/**
 * Looks for a newer version and downloads it in the background. Does nothing while a check, a download or a
 * ready update is there. Failures are logged and leave it idle, so the next check tries again.
 */
export async function checkForUpdate(): Promise<void> {
  if (useUpdates.getState().state.status !== "idle") return;
  setState({ status: "checking" });
  const found = await findUpdate(useSettingsStore.getState().settings.proxyUrl);
  if (!found.ok || !found.value) {
    setState({ status: "idle", last: found.ok ? null : found.failure.message });
    return;
  }
  const update = found.value;
  const { version } = update;
  setState({ status: "downloading", version, progress: null });
  const downloaded = await update.download((progress) => setState({ status: "downloading", version, progress }));
  setState(
    downloaded.ok ? { status: "ready", version, update } : { status: "idle", last: downloaded.failure.message },
  );
}

/**
 * Installs the downloaded update and restarts the app, once `confirmLeaving` agrees: the restart drops
 * everything unsaved. A failure leaves the update ready for another try.
 */
export async function installUpdate(confirmLeaving: () => Promise<boolean>): Promise<Result<void>> {
  if (useUpdates.getState().state.status !== "ready") return ok(undefined);
  if (!(await confirmLeaving())) return ok(undefined);
  const { state } = useUpdates.getState();
  // Another click got here first.
  if (state.status !== "ready") return ok(undefined);
  const { version, update } = state;
  setState({ status: "installing", version });
  // Before installing: on Windows the installer ends the app. Missing notes are no reason to stop an update.
  if (update.notes !== "") {
    const saved = await saveReleaseNotes({ version, notes: update.notes });
    if (!saved.ok) console.error("Could not keep the release notes.", saved.failure.message);
  }
  const result = await update.installAndRestart();
  if (!result.ok) setState(state);
  return result;
}

const CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Checks at start and then every hour. A check that falls due offline, or before the stored proxy is known,
 * waits until it can run. Returns the function that stops it.
 */
export function watchUpdates(): () => void {
  let due = true;
  const checkIfDue = () => {
    const { loaded } = useSettingsStore.getState();
    const { networkOnline } = useConnectionStore.getState();
    if (!due || !loaded || !networkOnline) return;
    due = false;
    void checkForUpdate();
  };
  checkIfDue();
  // The proxy and the network arrive in either order, so both can make a waiting check possible.
  const unsubscribeSettings = useSettingsStore.subscribe(checkIfDue);
  const unsubscribeConnection = useConnectionStore.subscribe(checkIfDue);
  const timer = setInterval(() => {
    due = true;
    checkIfDue();
  }, CHECK_INTERVAL_MS);
  return () => {
    unsubscribeSettings();
    unsubscribeConnection();
    clearInterval(timer);
  };
}
