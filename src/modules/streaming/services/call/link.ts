/** The connection of a call, to a real peer or to the practice peer in the same page. */
import type { MediaKind } from "./media";
import { sdpOf } from "./sdp";
import type { CallDirection, VideoCodec } from "./settings";

export interface CallLink {
  /** What came back. */
  remote: MediaStream;
  send: (kind: MediaKind, track: MediaStreamTrack | null) => Promise<void>;
  stats: () => Promise<Record<string, unknown>[]>;
  close: () => void;
}

export type DescriptionKind = "offer" | "answer";

/** What the user has to do while offer and answer are copied by hand. */
export interface Exchange {
  /** This side's description, to give to the other side. */
  own: { kind: DescriptionKind; sdp: string } | null;
  /** What has to be pasted now; `null` while the other side only has to act. */
  wanted: DescriptionKind | null;
}

/** A pasted text; `done` says why it cannot be used, or `null`. */
export interface Pasted {
  text: string;
  done: (problem: string | null) => void;
}

/** What a signaling server answered. */
export interface SignalReply {
  sdp: string;
  candidates: RTCIceCandidateInit[];
  /** Ends what the server opened for this call, or `null` when it opened nothing. */
  close: (() => void) | null;
}

/** How this side's offer or answer reaches the peer, and the other's comes back. */
export type Signal =
  | { type: "http"; post: (offer: string) => Promise<SignalReply> }
  | { type: "manual"; offers: boolean; show: (exchange: Exchange) => void; take: () => Promise<Pasted> };

/** What is negotiated, so a change needs a new call. */
export interface Negotiation {
  direction: CallDirection;
  codec: VideoCodec;
}

/** Puts the chosen codec first. One this computer lacks changes nothing. */
function preferCodec(transceiver: RTCRtpTransceiver, codec: VideoCodec): void {
  if (codec === "auto") return;
  const all = RTCRtpReceiver.getCapabilities("video")?.codecs ?? [];
  const wanted = `video/${codec}`.toLowerCase();
  const first = all.filter((c) => c.mimeType.toLowerCase() === wanted);
  if (first.length === 0) return;
  transceiver.setCodecPreferences([...first, ...all.filter((c) => !first.includes(c))]);
}

export interface PeerLinkPlan extends Negotiation {
  config: RTCConfiguration;
  signal: Signal;
  tracks: Record<MediaKind, MediaStreamTrack | null>;
}

/** A failure whose message is for the user. */
export class CallError extends Error {}

/** How long gathering addresses may take; what was found by then is used. */
const gatherWaitMs = 10_000;
/** How long connecting may take once both sides have both descriptions. */
const connectWaitMs = 30_000;

/** Settles with `wait`, or fails as soon as the call is ended. */
function unlessEnded<T>(wait: Promise<T>, ended: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new CallError("The call was ended."));
    if (ended.aborted) return stop();
    ended.addEventListener("abort", stop, { once: true });
    wait.then(resolve, reject).finally(() => ended.removeEventListener("abort", stop));
  });
}

function gathered(connection: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      connection.onicegatheringstatechange = null;
      resolve();
    };
    const timer = setTimeout(done, gatherWaitMs);
    connection.onicegatheringstatechange = () => {
      if (connection.iceGatheringState === "complete") done();
    };
    if (connection.iceGatheringState === "complete") done();
  });
}

/** `limitMs: null` waits as long as the other side takes to paste. */
function connected(connection: RTCPeerConnection, limitMs: number | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const failed = () => reject(new CallError("No way to the peer was found. Check the STUN and TURN servers."));
    const timer = limitMs === null ? undefined : setTimeout(failed, limitMs);
    const look = () => {
      if (connection.connectionState === "connected") resolve();
      else if (connection.connectionState === "failed") failed();
      else return;
      clearTimeout(timer);
      connection.removeEventListener("connectionstatechange", look);
    };
    connection.addEventListener("connectionstatechange", look);
    look();
  });
}

/** This side's description with its addresses in it. */
async function described(connection: RTCPeerConnection, relayOnly: boolean, ended: AbortSignal): Promise<string> {
  await connection.setLocalDescription();
  await unlessEnded(gathered(connection), ended);
  const sdp = connection.localDescription?.sdp;
  if (!sdp) throw new CallError("No description could be made.");
  if (relayOnly && !sdp.includes(" typ relay")) {
    throw new CallError("The TURN server gave no relay address, so nothing could get through.");
  }
  return sdp;
}

async function apply(connection: RTCPeerConnection, kind: DescriptionKind, text: string): Promise<void> {
  const sdp = sdpOf(text);
  if (sdp === null) throw new CallError(`This is not an ${kind} in SDP.`);
  try {
    await connection.setRemoteDescription({ type: kind, sdp });
  } catch (error) {
    throw new CallError(`This ${kind} cannot be used: ${error instanceof Error ? error.message : "unknown reason"}`);
  }
}

/** Waits for a pasted description that can be used; a refused one is asked for again. */
async function pasted(
  connection: RTCPeerConnection,
  kind: DescriptionKind,
  take: () => Promise<Pasted>,
  ended: AbortSignal,
): Promise<void> {
  for (;;) {
    const next = await unlessEnded(take(), ended);
    try {
      await apply(connection, kind, next.text);
      next.done(null);
      return;
    } catch (error) {
      next.done(error instanceof CallError ? error.message : `This ${kind} cannot be used.`);
    }
  }
}

/** Connects to a real peer. Ending the call through `ended` closes the connection. */
export async function openPeerLink(plan: PeerLinkPlan, onLost: () => void, ended: AbortSignal): Promise<CallLink> {
  let connection: RTCPeerConnection;
  try {
    connection = new RTCPeerConnection(plan.config);
  } catch (error) {
    throw new CallError(`A STUN or TURN server cannot be used: ${error instanceof Error ? error.message : "unknown reason"}`);
  }
  /** Ends the server's session, where there is one. */
  let release: (() => void) | null = null;
  const close = () => {
    connection.close();
    release?.();
    release = null;
  };
  ended.addEventListener("abort", close, { once: true });
  const relayOnly = plan.config.iceTransportPolicy === "relay";
  const senders: Partial<Record<MediaKind, RTCRtpSender>> = {};
  const remote = new MediaStream();
  const kinds: MediaKind[] = ["audio", "video"];

  try {
    const { signal } = plan;
    if (signal.type === "manual" && !signal.offers) {
      signal.show({ own: null, wanted: "offer" });
      await pasted(connection, "offer", signal.take, ended);
      // The offer says what there is to send and receive.
      for (const transceiver of connection.getTransceivers()) {
        const kind = transceiver.receiver.track.kind as MediaKind;
        if (senders[kind]) continue;
        transceiver.direction = plan.direction;
        if (kind === "video") preferCodec(transceiver, plan.codec);
        if (plan.direction !== "recvonly") await transceiver.sender.replaceTrack(plan.tracks[kind]);
        senders[kind] = transceiver.sender;
        remote.addTrack(transceiver.receiver.track);
      }
      const sdp = await described(connection, relayOnly, ended);
      signal.show({ own: { kind: "answer", sdp }, wanted: null });
      await unlessEnded(connected(connection, null), ended);
    } else {
      // Media servers expect what is sent to belong to one stream.
      const outgoing = new MediaStream();
      for (const kind of kinds) {
        const track = plan.direction === "recvonly" ? null : plan.tracks[kind];
        const transceiver = connection.addTransceiver(track ?? kind, {
          direction: plan.direction,
          streams: plan.direction === "recvonly" ? [] : [outgoing],
        });
        if (kind === "video") preferCodec(transceiver, plan.codec);
        senders[kind] = transceiver.sender;
        remote.addTrack(transceiver.receiver.track);
      }
      const offer = await described(connection, relayOnly, ended);
      if (signal.type === "http") {
        const posting = signal.post(offer);
        // A session the server opened after the call was ended is ended too.
        void posting.then((reply) => ended.aborted && reply.close?.()).catch(() => undefined);
        const reply = await unlessEnded(posting, ended);
        release = reply.close;
        await apply(connection, "answer", reply.sdp);
        // One that cannot be reached is no reason to give up.
        for (const candidate of reply.candidates) void connection.addIceCandidate(candidate).catch(() => undefined);
      } else {
        signal.show({ own: { kind: "offer", sdp: offer }, wanted: "answer" });
        await pasted(connection, "answer", signal.take, ended);
      }
      await unlessEnded(connected(connection, connectWaitMs), ended);
    }
  } catch (error) {
    close();
    throw error;
  }

  connection.addEventListener("connectionstatechange", () => {
    if (connection.connectionState === "failed") onLost();
  });
  return {
    remote,
    send: async (kind, track) => senders[kind]?.replaceTrack(track),
    stats: async () => [...(await connection.getStats()).values()] as Record<string, unknown>[],
    close,
  };
}

/**
 * Connects to a peer that returns everything it gets. `onLost` is called when the
 * connection fails later.
 */
export async function openPracticeLink(negotiation: Negotiation, onLost: () => void): Promise<CallLink> {
  const caller = new RTCPeerConnection();
  const peer = new RTCPeerConnection();
  const close = () => {
    caller.close();
    peer.close();
  };
  try {
    caller.onicecandidate = (event) => {
      if (event.candidate) void peer.addIceCandidate(event.candidate).catch(() => undefined);
    };
    peer.onicecandidate = (event) => {
      if (event.candidate) void caller.addIceCandidate(event.candidate).catch(() => undefined);
    };
    caller.onconnectionstatechange = () => {
      if (caller.connectionState === "failed") onLost();
    };

    const remote = new MediaStream();
    const senders = {
      audio: caller.addTransceiver("audio", { direction: negotiation.direction }),
      video: caller.addTransceiver("video", { direction: negotiation.direction }),
    };
    preferCodec(senders.video, negotiation.codec);
    remote.addTrack(senders.audio.receiver.track);
    remote.addTrack(senders.video.receiver.track);

    await caller.setLocalDescription();
    await peer.setRemoteDescription(caller.localDescription!);
    for (const transceiver of peer.getTransceivers()) {
      transceiver.direction = "sendrecv";
      await transceiver.sender.replaceTrack(transceiver.receiver.track);
    }
    await peer.setLocalDescription();
    await caller.setRemoteDescription(peer.localDescription!);

    return {
      remote,
      send: (kind, track) => senders[kind].sender.replaceTrack(track),
      stats: async () => [...(await caller.getStats()).values()] as Record<string, unknown>[],
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
