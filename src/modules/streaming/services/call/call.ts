/**
 * One call: the test picture first, then the user's camera and microphone once
 * they asked for them. Camera and microphone are never on after `end`.
 */
import { rememberDevice, rememberedDevices } from "./devices";
import {
  CallError,
  openPeerLink,
  openPracticeLink,
  type CallLink,
  type Exchange,
  type Negotiation,
  type SignalReply,
  type Pasted,
  type PeerLinkPlan,
  type Signal,
} from "./link";
import { mediaProblem, mediaProblemText, type MediaKind } from "./media";
import { noNumbers, readNumbers, type CallNumbers, type Totals } from "./numbers";
import { defaultCallSettings, receives, sends, sizeOf, type CallSettings } from "./settings";
import { createTestSource, type TestSource } from "./testSource";

export type CameraStep = "off" | "asking" | "check" | "sending";

/** Who is called. The servers are asked for only when the call starts. */
export type CallTarget =
  | { type: "practice" }
  | {
      type: "peer";
      config: () => Promise<RTCConfiguration>;
      signal: { type: "http"; post: (offer: string) => Promise<SignalReply> } | { type: "manual"; offers: boolean };
    };

export interface CallState {
  phase: "idle" | "starting" | "live";
  /** Copy and paste only, while the call is starting. */
  exchange: Exchange | null;
  /** What this call was started with. */
  settings: CallSettings;
  camera: CameraStep;
  /** The user's own tracks, while the camera or microphone is on. */
  own: MediaStream | null;
  remote: MediaStream | null;
  /** The test picture, as it is sent. */
  picture: MediaStream | null;
  muted: boolean;
  cameraStopped: boolean;
  devices: MediaDeviceInfo[];
  problems: string[];
  numbers: CallNumbers;
}

const idle: CallState = {
  phase: "idle",
  exchange: null,
  settings: defaultCallSettings,
  camera: "off",
  own: null,
  remote: null,
  picture: null,
  muted: false,
  cameraStopped: false,
  devices: [],
  problems: [],
  numbers: noNumbers,
};

/** What a call takes from the system; tests give their own. */
export interface CallSystem {
  open: (negotiation: Negotiation, onLost: () => void) => Promise<CallLink>;
  openPeer: (plan: PeerLinkPlan, onLost: () => void, ended: AbortSignal) => Promise<CallLink>;
  testSource: (settings: CallSettings) => TestSource;
  media: () => Pick<MediaDevices, "getUserMedia" | "enumerateDevices">;
}

const system: CallSystem = {
  open: openPracticeLink,
  openPeer: openPeerLink,
  testSource: createTestSource,
  media: () => navigator.mediaDevices,
};

const kinds: MediaKind[] = ["audio", "video"];
const statsEveryMs = 1000;

export class Call {
  private state: CallState = idle;
  private listeners = new Set<() => void>();
  private link: CallLink | null = null;
  private test: TestSource | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private totals: Totals | null = null;
  /** Goes up when the call or the camera is turned off, so late answers are dropped. */
  private callRun = 0;
  private mediaRun = 0;
  private ended = new AbortController();
  private awaitingPaste: ((pasted: Pasted) => void) | null = null;

  constructor(private readonly uses: CallSystem = system) {}

  getState = (): CallState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(change: Partial<CallState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  async start(target: CallTarget = { type: "practice" }, settings: CallSettings = defaultCallSettings): Promise<void> {
    if (this.state.phase !== "idle") return;
    const run = ++this.callRun;
    this.ended = new AbortController();
    this.set({ phase: "starting", problems: [], settings });
    try {
      const test = this.uses.testSource(settings);
      this.test = test;
      const link = await this.open(target, test);
      if (run !== this.callRun) return link.close();
      this.link = link;
      if (sends(settings.direction)) {
        await link.send("audio", this.test.audio);
        await link.send("video", this.test.video);
      }
      if (run !== this.callRun) return;
      this.totals = null;
      this.timer = setInterval(() => void this.measure(run), statsEveryMs);
      const picture = this.test.video && sends(settings.direction) ? new MediaStream([this.test.video]) : null;
      this.set({ phase: "live", remote: link.remote, picture, exchange: null });
    } catch (error) {
      if (run === this.callRun) this.end(error instanceof CallError ? error.message : "The call could not be started.");
    }
  }

  private async open(target: CallTarget, test: TestSource): Promise<CallLink> {
    const lost = () => this.end("The call was lost.");
    const { direction, codec } = this.state.settings;
    if (target.type === "practice") return this.uses.open({ direction, codec }, lost);
    const signal: Signal =
      target.signal.type === "http"
        ? target.signal
        : {
            ...target.signal,
            show: (exchange) => this.set({ exchange }),
            take: () => new Promise<Pasted>((resolve) => (this.awaitingPaste = resolve)),
          };
    const config = await target.config();
    this.ended.signal.throwIfAborted();
    return this.uses.openPeer(
      { config, signal, direction, codec, tracks: { audio: test.audio, video: test.video } },
      lost,
      this.ended.signal,
    );
  }

  /** Hands over the other side's offer or answer. Says why it cannot be used, or `null`. */
  paste(text: string): Promise<string | null> {
    const take = this.awaitingPaste;
    if (!take) return Promise.resolve("Nothing is waiting for this text.");
    this.awaitingPaste = null;
    return new Promise((done) => take({ text, done }));
  }

  private async measure(run: number): Promise<void> {
    const stats = await this.link?.stats().catch(() => null);
    if (!stats || run !== this.callRun) return;
    const { numbers, totals } = readNumbers(stats, this.totals, Date.now(), !receives(this.state.settings.direction));
    this.totals = totals;
    this.set({ numbers });
  }

  /** Asks for camera and microphone. Nothing of them is sent before `send`. */
  async turnOn(): Promise<void> {
    if (this.state.phase !== "live" || this.state.camera !== "off" || !sends(this.state.settings.direction)) return;
    const run = ++this.mediaRun;
    this.set({ camera: "asking", problems: [] });
    const { tracks, problems } = await this.ask();
    if (run !== this.mediaRun) return stopAll(tracks);
    for (const track of tracks) remember(track);
    if (tracks.length === 0) return this.set({ camera: "off", problems });
    this.watch(tracks);
    const devices = await this.uses.media().enumerateDevices().catch(() => []);
    if (run !== this.mediaRun) return stopAll(tracks);
    this.set({ camera: "check", own: new MediaStream(tracks), devices, problems, muted: false, cameraStopped: false });
  }

  /**
   * Both at once, so that the system asks once. Only if that fails, one at a
   * time: a missing camera still leaves the microphone, and it says which failed.
   */
  private async ask(): Promise<{ tracks: MediaStreamTrack[]; problems: string[] }> {
    try {
      const chosen = rememberedDevices();
      const both = await this.uses.media().getUserMedia({
        audio: this.constraints("audio", chosen.audio),
        video: this.constraints("video", chosen.video),
      });
      return { tracks: both.getTracks(), problems: [] };
    } catch {
      // Below finds out which one.
    }
    const tracks: MediaStreamTrack[] = [];
    const problems: string[] = [];
    for (const kind of kinds) {
      try {
        tracks.push(...(await this.acquire(kind, rememberedDevices()[kind])));
      } catch (error) {
        problems.push(mediaProblemText(kind, mediaProblem(error)));
      }
    }
    return { tracks, problems };
  }

  /** `exact`: the user picked this device just now; else it is only preferred. */
  private constraints(kind: MediaKind, deviceId?: string, exact = false): MediaTrackConstraints {
    const { settings } = this.state;
    const device = deviceId ? { deviceId: exact ? { exact: deviceId } : { ideal: deviceId } } : {};
    if (kind === "audio") {
      const { echoCancellation, noiseSuppression, autoGainControl } = settings;
      return { ...device, echoCancellation, noiseSuppression, autoGainControl };
    }
    const { width, height } = sizeOf(settings.size);
    return { ...device, width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: settings.frameRate } };
  }

  private async acquire(kind: MediaKind, deviceId?: string, exact = false): Promise<MediaStreamTrack[]> {
    const stream = await this.uses.media().getUserMedia({ [kind]: this.constraints(kind, deviceId, exact) });
    return stream.getTracks();
  }

  private watch(tracks: MediaStreamTrack[]) {
    for (const track of tracks) {
      track.onended = () => {
        const kind = track.kind as MediaKind;
        this.replaceOwn(kind, null);
        if (this.state.camera === "sending") void this.link?.send(kind, null);
        this.set({ problems: [...this.state.problems, mediaProblemText(kind, "stopped")] });
      };
    }
  }

  private replaceOwn(kind: MediaKind, track: MediaStreamTrack | null) {
    const others = this.state.own?.getTracks().filter((t) => t.kind !== kind) ?? [];
    this.set({ own: new MediaStream(track ? [...others, track] : others) });
  }

  private ownTrack = (kind: MediaKind): MediaStreamTrack | null =>
    this.state.own?.getTracks().find((track) => track.kind === kind) ?? null;

  /** Sends the camera and microphone in place of the test picture. */
  async send(): Promise<void> {
    if (this.state.camera !== "check") return;
    this.set({ camera: "sending" });
    for (const kind of kinds) await this.link?.send(kind, this.ownTrack(kind));
  }

  /** Turns camera and microphone off; the call goes on with the test picture. */
  turnOff(): void {
    this.mediaRun += 1;
    stopAll(this.state.own?.getTracks() ?? []);
    this.set({ camera: "off", own: null, muted: false, cameraStopped: false, problems: [] });
    void this.link?.send("audio", this.test?.audio ?? null);
    void this.link?.send("video", this.test?.video ?? null);
  }

  setMuted(muted: boolean): void {
    const track = this.ownTrack("audio");
    if (!track) return;
    track.enabled = !muted;
    this.set({ muted });
  }

  /** Ends the camera's track, so that its light goes off; starting it asks again. */
  async setCameraStopped(stopped: boolean): Promise<void> {
    if (!stopped) return this.choose("video", undefined);
    const track = this.ownTrack("video");
    if (!track) return;
    stopAll([track]);
    this.replaceOwn("video", null);
    this.set({ cameraStopped: true });
    if (this.state.camera === "sending") await this.link?.send("video", null);
  }

  async choose(kind: MediaKind, deviceId: string | undefined): Promise<void> {
    if (this.state.camera !== "check" && this.state.camera !== "sending") return;
    const run = this.mediaRun;
    let tracks: MediaStreamTrack[];
    try {
      tracks = await this.acquire(kind, deviceId ?? rememberedDevices()[kind], deviceId !== undefined);
    } catch (error) {
      if (run === this.mediaRun) this.set({ problems: [mediaProblemText(kind, mediaProblem(error))] });
      return;
    }
    if (run !== this.mediaRun) return stopAll(tracks);
    const [track = null] = tracks;
    if (track && deviceId) rememberDevice(kind, deviceId);
    const old = this.ownTrack(kind);
    if (old) stopAll([old]);
    this.watch(tracks);
    if (track && kind === "audio") track.enabled = !this.state.muted;
    this.replaceOwn(kind, track);
    this.set({ problems: [], ...(kind === "video" ? { cameraStopped: false } : {}) });
    if (this.state.camera === "sending") await this.link?.send(kind, track);
  }

  /** Ends the call and turns everything off. Safe to call at any time. */
  end(problem?: string): void {
    this.callRun += 1;
    this.mediaRun += 1;
    this.ended.abort();
    this.awaitingPaste = null;
    clearInterval(this.timer);
    stopAll(this.state.own?.getTracks() ?? []);
    this.test?.stop();
    this.link?.close();
    this.test = null;
    this.link = null;
    this.state = idle;
    this.set({ problems: problem ? [problem] : [] });
  }
}

/** The device in use is preferred next time. */
function remember(track: MediaStreamTrack): void {
  const id = track.getSettings?.().deviceId;
  if (id) rememberDevice(track.kind as MediaKind, id);
}

/** `stop` does not fire `ended`, so this never reads as unplugged. */
function stopAll(tracks: MediaStreamTrack[]): void {
  for (const track of tracks) track.stop();
}
