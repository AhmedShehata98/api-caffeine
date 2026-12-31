import { describe, expect, it } from "vitest";

import { connectionDraftsEqual, emptyConnectionDraft, secretFields, toConnection, toRow } from "./models";
import { drawing, lostPoints, padMessage, readPadPoint } from "./pad";
import { credentialKey, emptyPeer, maskSdp, peerKind, sdpSummary } from "./peer";
import { prepareSave } from "./service";

const draft = () => {
  const peer = emptyPeer("offer");
  peer.iceServers = [{ id: "s1", url: "turn:turn.test:3478", username: "u", credential: "turn-canary" }];
  return { ...emptyConnectionDraft("Call"), peer };
};

describe("WebRTC connection", () => {
  it("keeps the TURN password on the device", () => {
    expect(secretFields(draft())).toEqual([{ key: "ice.s1.credential", value: "turn-canary" }]);
    const saved = prepareSave(draft(), {}, []);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(JSON.stringify(toRow(saved.value.draft))).not.toContain("turn-canary");
    expect(saved.value.local[credentialKey("s1")]).toBe("turn-canary");
  });

  it("reads back what it stored", () => {
    const saved = prepareSave(draft(), {}, []);
    if (!saved.ok) throw new Error("not saved");
    const read = toConnection({
      id: "c1",
      organization_id: "o1",
      project_id: "p1",
      name: "Call",
      protocol: "webrtc",
      settings_version: 1,
      version: 1,
      updated_at: "2026-12-31T00:00:00Z",
      ...toRow(saved.value.draft),
    });
    expect(connectionDraftsEqual(read.draft, saved.value.draft)).toBe(true);
  });

  it("names a channel that has no label", () => {
    const peer = emptyPeer();
    peer.channels = [{ id: "a", label: " ", ordered: true, maxRetransmits: null, protocol: "" }];
    expect(peerKind(peer, emptyConnectionDraft("x").request).channels[0]?.label).toBe("channel 1");
  });

  it("hides the password of a description and says what it holds", () => {
    const sdp = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=ice-pwd:canary\r\na=candidate:1 1 udp 1 1.2.3.4 5 typ host\r\n";
    expect(maskSdp(sdp)).not.toContain("canary");
    expect(maskSdp(sdp)).toContain("a=ice-pwd:••••••\r\n");
    expect(sdpSummary(sdp)).toBe("data channels · 1 host candidates");
  });
});

describe("shared pad", () => {
  it("reads its own points and nothing else", () => {
    const point = { stroke: 2, n: 7, x: 0.25, y: 0.5 };
    expect(readPadPoint(padMessage(point))).toEqual(point);
    expect(readPadPoint("hello")).toBeNull();
    expect(readPadPoint('{"pad":1}')).toBeNull();
    expect(drawing(10)).toHaveLength(10);
  });

  it("counts a point as lost once a later one arrived", () => {
    const point = (n: number) => ({ stroke: 1, n, x: 0, y: 0 });
    expect(lostPoints([point(1), point(2), point(3), point(4)], [point(1), point(3)])).toEqual([point(2)]);
  });
});
