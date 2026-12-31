import { describe, expect, it } from "vitest";

import { emptyPeer, isMediaOnly, peerFromJson, peerKind, usesAddress } from "./peer";

const request = { url: "wss://example.test/signal" } as Parameters<typeof peerKind>[1];

describe("signaling that goes to an address", () => {
  it("tells Rust the fields of the WebSocket messages", () => {
    const peer = { ...emptyPeer("websocket"), answerPath: "data.sdp" };
    expect(peerKind(peer, request).signaling).toEqual({
      type: "webSocket",
      request,
      offerPath: "sdp",
      answerPath: "data.sdp",
      candidatePath: "candidate",
    });
  });

  it("knows a media server has no channels to connect", () => {
    expect(peerKind(emptyPeer("whip"), request).signaling).toEqual({ type: "whip", request });
    expect(["http", "websocket", "whip", "whep"].map((k) => usesAddress(k as "http"))).toEqual([true, true, true, true]);
    expect(isMediaOnly("whep")).toBe(true);
    expect(isMediaOnly("websocket")).toBe(false);
  });

  it("keeps the fields of a saved connection", () => {
    expect(peerFromJson({ signaling: "websocket", offerPath: "a.b" })).toMatchObject({
      signaling: "websocket",
      offerPath: "a.b",
      answerPath: "sdp",
    });
  });
});
