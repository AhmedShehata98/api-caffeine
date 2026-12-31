import { beforeEach, describe, expect, it, vi } from "vitest";

import { Call, type CallSystem } from "./call";
import { rememberDevice, rememberedDevices } from "./devices";
import { CallError, type PeerLinkPlan } from "./link";
import { defaultCallSettings } from "./settings";
import type { MediaKind } from "./media";

class FakeTrack {
  enabled = true;
  stopped = false;
  onended: (() => void) | null = null;
  constructor(readonly kind: MediaKind) {}
  stop() {
    this.stopped = true;
  }
  getSettings() {
    return {};
  }
}

class FakeStream {
  constructor(private readonly tracks: FakeTrack[] = []) {}
  getTracks() {
    return this.tracks;
  }
}

const named = (name: string) => Object.assign(new Error(name), { name });

function setUp(failures: Partial<Record<MediaKind, string>> = {}) {
  const acquired: FakeTrack[] = [];
  const sent: [MediaKind, unknown][] = [];
  const test = { video: new FakeTrack("video"), audio: new FakeTrack("audio"), stop: vi.fn() };
  const link = {
    remote: new FakeStream(),
    send: vi.fn(async (kind: MediaKind, track: unknown) => void sent.push([kind, track])),
    stats: vi.fn(async () => []),
    close: vi.fn(),
  };
  const media = {
    getUserMedia: vi.fn(async (wanted: MediaStreamConstraints) => {
      const asked = (["audio", "video"] as const).filter((kind) => wanted[kind]);
      const failure = asked.map((kind) => failures[kind]).find(Boolean);
      if (failure) throw named(failure);
      const tracks = asked.map((kind) => new FakeTrack(kind));
      acquired.push(...tracks);
      return new FakeStream(tracks) as unknown as MediaStream;
    }),
    enumerateDevices: vi.fn(async () => []),
  };
  const openPeer = vi.fn(async (_plan: PeerLinkPlan, _onLost: () => void, _ended: AbortSignal) => link);
  const uses = { open: vi.fn(async () => link), openPeer, testSource: () => test, media: () => media } as unknown as CallSystem;
  return { call: new Call(uses), acquired, sent, test, link, media, openPeer, uses };
}

describe("Call", () => {
  beforeEach(() => {
    vi.stubGlobal("MediaStream", FakeStream);
    localStorage.clear();
  });

  it("starts with the test picture and leaves camera and microphone alone", async () => {
    const { call, sent, test, media } = setUp();
    await call.start();
    expect(call.getState().phase).toBe("live");
    expect(sent).toEqual([
      ["audio", test.audio],
      ["video", test.video],
    ]);
    expect(media.getUserMedia).not.toHaveBeenCalled();
    call.end();
  });

  it("sends the user's tracks only after Send, and stops them when turned off", async () => {
    const { call, acquired, sent, test } = setUp();
    await call.start();
    await call.turnOn();
    expect(call.getState().camera).toBe("check");
    expect(sent).toHaveLength(2);

    await call.send();
    expect(sent.slice(2)).toEqual([
      ["audio", acquired[0]],
      ["video", acquired[1]],
    ]);

    call.turnOff();
    expect(acquired.every((track) => track.stopped)).toBe(true);
    expect(sent.at(-1)).toEqual(["video", test.video]);
    call.end();
  });

  it("asks with the chosen settings and prefers the device used last", async () => {
    const { call, media, uses } = setUp();
    rememberDevice("video", "usb-camera");
    await call.start({ type: "practice" }, { ...defaultCallSettings, size: "1280x720", codec: "VP9", noiseSuppression: false });
    await call.turnOn();

    expect(uses.open).toHaveBeenCalledWith({ direction: "sendrecv", codec: "VP9" }, expect.any(Function));
    expect(media.getUserMedia).toHaveBeenCalledWith({
      audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true },
      video: {
        deviceId: { ideal: "usb-camera" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    });
    call.end();
  });

  it("remembers only a device that could be opened", async () => {
    const { call, media } = setUp();
    await call.start();
    await call.turnOn();
    await call.choose("video", "usb-camera");
    expect(rememberedDevices().video).toBe("usb-camera");

    media.getUserMedia.mockRejectedValueOnce(named("NotReadableError"));
    await call.choose("video", "busy-camera");
    expect(rememberedDevices().video).toBe("usb-camera");
    call.end();
  });

  it("sends nothing and never asks for the camera when it only receives", async () => {
    const { call, media, sent } = setUp();
    await call.start({ type: "practice" }, { ...defaultCallSettings, direction: "recvonly" });
    await call.turnOn();
    expect(sent).toEqual([]);
    expect(media.getUserMedia).not.toHaveBeenCalled();
    expect(call.getState().picture).toBeNull();
    call.end();
  });

  it("asks for camera and microphone in one request", async () => {
    const { call, media } = setUp();
    await call.start();
    await call.turnOn();
    expect(media.getUserMedia).toHaveBeenCalledTimes(1);
    call.end();
  });

  it("goes on with the microphone when the camera is blocked", async () => {
    const { call, acquired } = setUp({ video: "NotAllowedError" });
    await call.start();
    await call.turnOn();
    expect(call.getState().camera).toBe("check");
    expect(acquired.map((t) => t.kind)).toEqual(["audio"]);
    expect(call.getState().problems[0]).toContain("does not let the app use the camera");
    call.end();
  });

  it("stays off when neither can be used", async () => {
    const { call } = setUp({ video: "NotFoundError", audio: "NotReadableError" });
    await call.start();
    await call.turnOn();
    expect(call.getState().camera).toBe("off");
    expect(call.getState().problems).toHaveLength(2);
    call.end();
  });

  it("turns off a camera that answers after the call ended", async () => {
    const { call, media, link } = setUp();
    await call.start();
    const late = new FakeTrack("audio");
    let answer: (stream: MediaStream) => void = () => undefined;
    media.getUserMedia.mockImplementationOnce(() => new Promise<MediaStream>((resolve) => (answer = resolve)));
    const turning = call.turnOn();
    call.end();
    answer(new FakeStream([late]) as unknown as MediaStream);
    await turning;
    expect(late.stopped).toBe(true);
    expect(link.close).toHaveBeenCalled();
    expect(call.getState().camera).toBe("off");
  });

  it("stops the camera track for Stop camera and only silences it for Mute", async () => {
    const { call, acquired } = setUp();
    await call.start();
    await call.turnOn();
    const [audio, video] = acquired;

    call.setMuted(true);
    expect(audio?.enabled).toBe(false);
    expect(audio?.stopped).toBe(false);

    await call.setCameraStopped(true);
    expect(video?.stopped).toBe(true);

    await call.setCameraStopped(false);
    expect(call.getState().cameraStopped).toBe(false);
    expect(acquired).toHaveLength(3);
    call.end();
    expect(acquired.every((track) => track.stopped)).toBe(true);
  });

  it("says when a device stops by itself and keeps the other", async () => {
    const { call, acquired, sent } = setUp();
    await call.start();
    await call.turnOn();
    await call.send();
    acquired[1]?.onended?.();
    expect(sent.at(-1)).toEqual(["video", null]);
    expect(call.getState().own?.getTracks()).toEqual([acquired[0]]);
    expect(call.getState().problems[0]).toContain("camera stopped");
    call.end();
  });

  it("hands a pasted text to the waiting exchange and says why it was refused", async () => {
    const { call, openPeer, link } = setUp();
    openPeer.mockImplementationOnce(async ({ signal }) => {
      if (signal.type !== "manual") throw new Error("not copy and paste");
      signal.show({ own: null, wanted: "offer" });
      (await signal.take()).done("This is not an offer in SDP.");
      (await signal.take()).done(null);
      return link;
    });
    const starting = call.start({
      type: "peer",
      config: async () => ({}),
      signal: { type: "manual", offers: false },
    });
    await vi.waitFor(() => expect(call.getState().exchange?.wanted).toBe("offer"));

    await expect(call.paste("hello")).resolves.toBe("This is not an offer in SDP.");
    await expect(call.paste("v=0")).resolves.toBeNull();
    await starting;
    expect(call.getState()).toMatchObject({ phase: "live", exchange: null });
    call.end();
  });

  it("says why a call to a peer could not start, and ends the wait when cancelled", async () => {
    const { call, openPeer, test } = setUp();
    openPeer.mockRejectedValueOnce(new CallError("The server answered the offer with status 403."));
    await call.start({ type: "peer", config: async () => ({}), signal: { type: "http", post: async () => ({ sdp: "", candidates: [], close: null }) } });
    expect(call.getState().problems).toEqual(["The server answered the offer with status 403."]);
    expect(test.stop).toHaveBeenCalled();

    let ended: AbortSignal | undefined;
    openPeer.mockImplementationOnce((_plan, _onLost, signal) => {
      ended = signal;
      return new Promise(() => undefined);
    });
    void call.start({ type: "peer", config: async () => ({}), signal: { type: "manual", offers: true } });
    await vi.waitFor(() => expect(ended).toBeDefined());
    call.end();
    expect(ended?.aborted).toBe(true);
    expect(call.getState().phase).toBe("idle");
  });
});
