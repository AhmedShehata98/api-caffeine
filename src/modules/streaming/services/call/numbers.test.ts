import { describe, expect, it } from "vitest";

import { readNumbers } from "./numbers";

const report = (videoBytes: number, audioBytes: number) => [
  { type: "candidate-pair", state: "succeeded", nominated: true, currentRoundTripTime: 0.012 },
  { type: "candidate-pair", state: "failed", nominated: false, currentRoundTripTime: 9 },
  { type: "inbound-rtp", kind: "video", bytesReceived: videoBytes, packetsReceived: 90, packetsLost: 10 },
  { type: "inbound-rtp", kind: "audio", bytesReceived: audioBytes, packetsReceived: 100, packetsLost: 0, jitter: 0.004 },
];

describe("call numbers", () => {
  it("reads round trip, loss and jitter, and rates once there are two reports", () => {
    const first = readNumbers(report(1000, 100), null, 0);
    expect(first.numbers).toEqual({ rttMs: 12, lossPercent: 5, jitterMs: 4, videoKbps: null, audioKbps: null, codec: null });

    const second = readNumbers(report(126_000, 5_100), first.totals, 1000);
    expect(second.numbers.videoKbps).toBe(1000);
    expect(second.numbers.audioKbps).toBe(40);
  });

  it("counts what is sent when nothing comes back", () => {
    const sent = (bytesSent: number) => [{ type: "outbound-rtp", kind: "video", bytesSent }];
    const first = readNumbers(sent(0), null, 0, true);
    expect(readNumbers(sent(125_000), first.totals, 1000, true).numbers.videoKbps).toBe(1000);
  });

  it("names the video codec, also when only sending", () => {
    const stats = [
      { type: "outbound-rtp", kind: "video", codecId: "c1" },
      { type: "codec", id: "c1", mimeType: "video/VP9" },
    ];
    expect(readNumbers(stats, null, 0).numbers.codec).toBe("VP9");
  });

  it("says nothing it does not know", () => {
    expect(readNumbers([], null, 0).numbers).toEqual({
      rttMs: null,
      lossPercent: null,
      jitterMs: null,
      videoKbps: null,
      audioKbps: null,
      codec: null,
    });
  });
});
