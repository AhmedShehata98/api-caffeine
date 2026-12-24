import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";

import { unexpectedFailure } from "../failure";
import { fail, ok, type Result } from "./result";

/** Percent of the download, or null while the server has not said how big it is. */
export type DownloadProgress = number | null;

export interface AvailableUpdate {
  version: string;
  /** Markdown from the change log; empty when the release has none. */
  notes: string;
  /** Called only when the whole percent changes: chunks arrive far more often. */
  download: (onProgress: (progress: DownloadProgress) => void) => Promise<Result<void>>;
  /** Installs what `download` fetched and restarts. On Windows the installer ends the app, so it may never return. */
  installAndRestart: () => Promise<Result<void>>;
}

/** Keeps the cause for the log; the UI only gets the message. */
function failed(message: string, error: unknown): Result<never> {
  console.error(message, error);
  return fail(unexpectedFailure(message));
}

/** The version that is running, or null when it cannot be read. */
export async function currentVersion(): Promise<string | null> {
  try {
    return await getVersion();
  } catch (error) {
    console.error("Could not read the app version.", error);
    return null;
  }
}

/** The plugin's error when a newer release has no file for this kind of build, such as the Arch package. */
const hasNoFile = (error: unknown) => /fallback platforms/i.test(String(error));

const CHECK_TIMEOUT_MS = 30_000;

/** Asks the release endpoint for a newer version. Null when this one is the newest. */
export async function findUpdate(proxyUrl: string | null): Promise<Result<AvailableUpdate | null>> {
  try {
    const update = await check({ timeout: CHECK_TIMEOUT_MS, proxy: proxyUrl ?? undefined });
    if (!update) return ok(null);
    let installed = false;
    return ok({
      version: update.version,
      notes: update.body?.trim() ?? "",

      download: async (onProgress) => {
        let total = 0;
        let received = 0;
        let shown: DownloadProgress = null;
        try {
          await update.download((event) => {
            if (event.event === "Started") total = event.data.contentLength ?? 0;
            if (event.event !== "Progress" || total === 0) return;
            received += event.data.chunkLength;
            const percent = Math.min(100, Math.floor((received / total) * 100));
            if (percent === shown) return;
            shown = percent;
            onProgress(percent);
          });
          return ok(undefined);
        } catch (error) {
          // Frees the Rust side; the next check makes a new one.
          await update.close().catch(() => {});
          return failed("Could not download the update.", error);
        }
      },

      installAndRestart: async () => {
        try {
          // Installing uses up the download, so a second try after a failed restart only restarts.
          if (!installed) await update.install();
          installed = true;
          await relaunch();
          return ok(undefined);
        } catch (error) {
          return failed(
            installed
              ? "The update is installed. Close and open the app to use it."
              : "Could not install the update. Please try again.",
            error,
          );
        }
      },
    });
  } catch (error) {
    return failed(
      hasNoFile(error)
        ? "A new version is out, but this build cannot update itself. Install it from the GitHub releases page."
        : "Could not check for updates.",
      error,
    );
  }
}
