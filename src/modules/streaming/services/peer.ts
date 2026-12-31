import { callSettingsFromJson, defaultCallSettings, type CallSettings } from "./call/settings";
import type { StreamDataChannel, StreamIceServer, StreamSignaling } from "../../../lib/ipc/stream";
import type { HttpRequestDraft } from "../../../lib/ipc/bindings/request";
import { isRow, optNumber, optString } from "../../../lib/supabase/rows";

/** How offer and answer reach the other side: `offer` and `answer` are copy and paste. */
export type SignalingKind = "practice" | "offer" | "answer" | "http" | "websocket" | "whip" | "whep";

export const signalingKinds: { value: SignalingKind; label: string }[] = [
  { value: "practice", label: "Practice peer on this computer" },
  { value: "http", label: "HTTP POST to the address" },
  { value: "offer", label: "Copy and paste: I make the offer" },
  { value: "answer", label: "Copy and paste: I answer an offer" },
  { value: "websocket", label: "Messages over a WebSocket" },
  { value: "whip", label: "WHIP: publish to a media server" },
  { value: "whep", label: "WHEP (draft): play from a media server" },
];

/** The offer goes to the address of the connection. */
export const usesAddress = (kind: SignalingKind): boolean =>
  kind === "http" || kind === "websocket" || isMediaOnly(kind);

/** A media server: a call without data channels, so there is nothing to connect first. */
export const isMediaOnly = (kind: SignalingKind): kind is "whip" | "whep" => kind === "whip" || kind === "whep";

export interface PeerChannel {
  id: string;
  label: string;
  ordered: boolean;
  /** `null`: sent again until it arrives. */
  maxRetransmits: number | null;
  protocol: string;
}

export const maxChannels = 8;
export const maxIceServers = 4;

/** What a WebRTC connection has; `request.url` is where an offer is POSTed. */
export interface PeerOptions {
  signaling: SignalingKind;
  /** HTTP only: `{"type":"offer","sdp":…}` instead of the SDP alone. */
  json: boolean;
  /** WebSocket only: the fields of the messages; dots go into objects. */
  offerPath: string;
  answerPath: string;
  candidatePath: string;
  iceServers: StreamIceServer[];
  relayOnly: boolean;
  channels: PeerChannel[];
  /** What a call sends. */
  call: CallSettings;
}

/** A reliable channel for messages, and one that may lose some for the shared pad. */
export const emptyPeer = (signaling: SignalingKind = "practice"): PeerOptions => ({
  signaling,
  json: true,
  offerPath: "sdp",
  answerPath: "sdp",
  candidatePath: "candidate",
  iceServers: [],
  relayOnly: false,
  channels: [
    { id: "chat", label: "chat", ordered: true, maxRetransmits: null, protocol: "" },
    { id: "pad", label: "pad", ordered: false, maxRetransmits: 0, protocol: "" },
  ],
  call: defaultCallSettings,
});

export const credentialKey = (serverId: string): string => `ice.${serverId}.credential`;

export const isReliable = (channel: { ordered: boolean; maxRetransmits: number | null }): boolean =>
  channel.maxRetransmits === null;

export function channelSummary(channel: { ordered: boolean; maxRetransmits: number | null }): string {
  const order = channel.ordered ? "ordered" : "any order";
  const { maxRetransmits: retries } = channel;
  if (retries === null) return `reliable, ${order}`;
  return `${retries === 0 ? "never sent again" : `sent again at most ${retries}×`}, ${order}`;
}

export function peerFromJson(value: unknown): PeerOptions {
  const row = isRow(value) ? value : {};
  const usual = emptyPeer();
  const list = (name: string, max: number) => {
    const entries = row[name];
    return Array.isArray(entries) ? entries.filter(isRow).slice(0, max) : null;
  };
  return {
    signaling: signalingKinds.find((k) => k.value === row["signaling"])?.value ?? usual.signaling,
    json: row["json"] !== false,
    offerPath: optString(row, "offerPath") ?? usual.offerPath,
    answerPath: optString(row, "answerPath") ?? usual.answerPath,
    candidatePath: optString(row, "candidatePath") ?? usual.candidatePath,
    // The keys are written in one order, so two copies of a list compare equal.
    iceServers: (list("iceServers", maxIceServers) ?? []).map((server, index) => ({
      id: optString(server, "id") ?? String(index),
      url: optString(server, "url") ?? "",
      username: optString(server, "username") ?? "",
      credential: optString(server, "credential") ?? "",
    })),
    relayOnly: row["relayOnly"] === true,
    channels:
      list("channels", maxChannels)?.map((channel, index) => ({
        id: optString(channel, "id") ?? String(index),
        label: optString(channel, "label") ?? "",
        ordered: channel["ordered"] !== false,
        maxRetransmits: optNumber(channel, "maxRetransmits") ?? null,
        protocol: optString(channel, "protocol") ?? "",
      })) ?? usual.channels,
    call: callSettingsFromJson(row["call"]),
  };
}

function signalingOf(peer: PeerOptions, request: HttpRequestDraft): StreamSignaling {
  switch (peer.signaling) {
    case "practice":
      return { type: "practice" };
    case "http":
      return { type: "http", request, json: peer.json };
    case "websocket": {
      const { offerPath, answerPath, candidatePath } = peer;
      return { type: "webSocket", request, offerPath, answerPath, candidatePath };
    }
    case "whip":
    case "whep":
      return { type: peer.signaling, request };
    case "offer":
    case "answer":
      return { type: "manual", offers: peer.signaling === "offer" };
  }
}

/** What Rust is told. */
export function peerKind(peer: PeerOptions, request: HttpRequestDraft) {
  const signaling = signalingOf(peer, request);
  const channels: StreamDataChannel[] = peer.channels.map((channel, index) => ({
    label: channel.label.trim() || `channel ${index + 1}`,
    ordered: channel.ordered,
    maxRetransmits: channel.maxRetransmits,
    protocol: channel.protocol.trim(),
  }));
  return {
    type: "webrtc" as const,
    signaling,
    iceServers: peer.iceServers,
    relayOnly: peer.relayOnly,
    channels,
  };
}

/** The description without the password that protects this one attempt, for reading. */
export const maskSdp = (sdp: string): string => sdp.replaceAll(/^a=ice-pwd:[^\r\n]*/gm, "a=ice-pwd:••••••");

/** What a description holds, in a few words. */
export function sdpSummary(sdp: string): string {
  const lines = sdp.split(/\r?\n/);
  const media = lines.filter((line) => line.startsWith("m=")).map((line) => line.slice(2).split(" ")[0] ?? "");
  const kinds = lines.flatMap((line) => / typ (\w+)/.exec(line)?.[1] ?? []);
  const counted = [...new Set(kinds)].map((kind) => `${kinds.filter((k) => k === kind).length} ${kind}`);
  const names = media.map((name) => (name === "application" ? "data channels" : name));
  return [
    names.join(", ") || "no media",
    counted.length > 0 ? `${counted.join(", ")} candidates` : "no candidates",
  ].join(" · ");
}
