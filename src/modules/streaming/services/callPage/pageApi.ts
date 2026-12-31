/** The page's side of the server inside the app. */
import { isRow } from "../../../../lib/supabase/rows";
import type { StreamCallAnswer, StreamIceServer } from "../../../../lib/ipc/stream";
import { CallError, type SignalReply } from "../call/link";

async function ask(path: string, body?: string, keepalive = false): Promise<string> {
  const response = await fetch(path, body === undefined ? undefined : { method: "POST", body, keepalive });
  const text = await response.text();
  if (!response.ok) throw new CallError(text || "API Caffeine did not answer.");
  return text;
}

export const readSetup = (): Promise<string> => ask("/api/setup");

export async function iceServers(): Promise<RTCIceServer[]> {
  const servers = JSON.parse(await ask("/api/servers", "")) as StreamIceServer[];
  return servers.map((s) => ({ urls: s.url, username: s.username, credential: s.credential }));
}

export async function postOffer(offer: string): Promise<SignalReply> {
  const { sdp, candidates, resource } = JSON.parse(await ask("/api/offer", offer)) as StreamCallAnswer;
  return {
    sdp,
    candidates: candidates.map((c) => ({
      candidate: c.candidate,
      sdpMid: c.sdpMid,
      sdpMLineIndex: c.sdpMLineIndex,
    })),
    // Sent also while the tab is closing.
    close: resource === null ? null : () => void ask("/api/close", resource, true).catch(() => undefined),
  };
}

export const sendReport = (report: string): Promise<string> => ask("/api/state", report);

/** Waits for the app's next command; `null` when none came. Throws when the app is gone. */
export async function nextCommand(): Promise<string | null> {
  const value: unknown = JSON.parse(await ask("/api/commands"));
  return isRow(value) && typeof value["command"] === "string" ? value["command"] : null;
}
