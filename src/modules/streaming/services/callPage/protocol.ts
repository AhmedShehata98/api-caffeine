/** What the app and its browser call page say to each other, as JSON. */
import { isRow, optNumber, optString } from "../../../../lib/supabase/rows";
import type { CallState, CameraStep } from "../call/call";
import { noNumbers, type CallNumbers } from "../call/numbers";
import { receives, sends, type CallSettings } from "../call/settings";
import type { SignalingKind } from "../peer";

/** What the page is told before anything. */
export interface CallPageSetup {
  name: string;
  signaling: SignalingKind;
  relayOnly: boolean;
  settings: CallSettings;
  theme: string;
}

export type CallPageCommand =
  | { type: "mute"; muted: boolean }
  | { type: "camera"; on: boolean }
  | { type: "end" }
  /** The call was left in the app, which stops serving the page. */
  | { type: "gone" };

export function commandFrom(text: string): CallPageCommand | null {
  const row = parsed(text);
  switch (row["type"]) {
    case "mute":
      return { type: "mute", muted: row["muted"] === true };
    case "camera":
      return { type: "camera", on: row["on"] === true };
    case "end":
      return { type: "end" };
    case "gone":
      return { type: "gone" };
    default:
      return null;
  }
}

/** The page's account of its call. The app never has the pictures, only this. */
export interface PageReport {
  phase: CallState["phase"];
  camera: CameraStep;
  muted: boolean;
  cameraStopped: boolean;
  sends: boolean;
  receives: boolean;
  /** The names of the devices in use. */
  devices: string[];
  numbers: CallNumbers;
  problems: string[];
}

export function reportOf(state: CallState): PageReport {
  const { phase, camera, muted, cameraStopped, numbers, problems, settings } = state;
  return {
    phase,
    camera,
    muted,
    cameraStopped,
    sends: sends(settings.direction),
    receives: receives(settings.direction),
    devices: state.own?.getTracks().map((track) => track.label).filter(Boolean) ?? [],
    numbers,
    problems,
  };
}

function parsed(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text);
    return isRow(value) ? value : {};
  } catch {
    return {};
  }
}

const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v) => typeof v === "string") : []);

export function reportFrom(text: string): PageReport {
  const row = parsed(text);
  const numbers = isRow(row["numbers"]) ? row["numbers"] : {};
  const phases = ["idle", "starting", "live"] as const;
  const steps = ["off", "asking", "check", "sending"] as const;
  return {
    phase: phases.find((p) => p === row["phase"]) ?? "idle",
    camera: steps.find((s) => s === row["camera"]) ?? "off",
    muted: row["muted"] === true,
    cameraStopped: row["cameraStopped"] === true,
    sends: row["sends"] !== false,
    receives: row["receives"] !== false,
    devices: texts(row["devices"]),
    numbers: {
      ...noNumbers,
      rttMs: optNumber(numbers, "rttMs") ?? null,
      lossPercent: optNumber(numbers, "lossPercent") ?? null,
      jitterMs: optNumber(numbers, "jitterMs") ?? null,
      videoKbps: optNumber(numbers, "videoKbps") ?? null,
      audioKbps: optNumber(numbers, "audioKbps") ?? null,
      codec: optString(numbers, "codec") ?? null,
    },
    problems: texts(row["problems"]),
  };
}
