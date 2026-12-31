/** The connection of a call, and the practice peer that answers it in the same page. */
import type { MediaKind } from "./media";

export interface CallLink {
  /** What came back. */
  remote: MediaStream;
  send: (kind: MediaKind, track: MediaStreamTrack | null) => Promise<void>;
  stats: () => Promise<Record<string, unknown>[]>;
  close: () => void;
}

/**
 * Connects to a peer that returns everything it gets. `onLost` is called when the
 * connection fails later.
 */
export async function openPracticeLink(onLost: () => void): Promise<CallLink> {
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
      audio: caller.addTransceiver("audio", { direction: "sendrecv" }),
      video: caller.addTransceiver("video", { direction: "sendrecv" }),
    };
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
