/**
 * The camera and microphone chosen last. Kept on this computer only: a device id
 * means nothing elsewhere.
 */
import type { MediaKind } from "./media";

const key = "api-caffeine.streaming.callDevices";

export function rememberedDevices(): Partial<Record<MediaKind, string>> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    const row = typeof stored === "object" && stored !== null ? (stored as Record<string, unknown>) : {};
    return {
      ...(typeof row["audio"] === "string" ? { audio: row["audio"] } : {}),
      ...(typeof row["video"] === "string" ? { video: row["video"] } : {}),
    };
  } catch {
    return {};
  }
}

export function rememberDevice(kind: MediaKind, deviceId: string): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ...rememberedDevices(), [kind]: deviceId }));
  } catch {
    // Without storage the system's usual device is used next time.
  }
}
