import { beforeEach, describe, expect, it, vi } from "vitest";

import { Call, type CallSystem } from "./call";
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
  const uses = { open: vi.fn(async () => link), testSource: () => test, media: () => media } as unknown as CallSystem;
  return { call: new Call(uses), acquired, sent, test, link, media };
}

describe("Call", () => {
  beforeEach(() => {
    vi.stubGlobal("MediaStream", FakeStream);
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
});
