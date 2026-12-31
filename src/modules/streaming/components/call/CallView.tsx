import { Mic, MicOff, Video, VideoOff } from "lucide-react";
import { useState } from "react";

import { filledButtonClass, smallOutlinedButtonClass } from "../../../../components/buttons";
import { errorTextClass } from "../../../../components/forms";
import type { Call, CallState } from "../../services/call/call";
import { deviceName, type MediaKind } from "../../services/call/media";
import type { CallNumbers } from "../../services/call/numbers";
import { smallTonalButtonClass } from "../styles";
import { VideoTile } from "./VideoTile";

interface Props {
  call: Call;
  state: CallState;
  /** The connection is live and its peer can be called. */
  live: boolean;
  /** Only the practice peer can be called so far. */
  practice: boolean;
}

/** The test picture, or your camera and microphone, and what comes back (UI_UX_SPEC.md S14). */
export function CallView({ call, state, live, practice }: Props) {
  const [hear, setHear] = useState(false);
  const { camera, own, phase } = state;
  const problems = state.problems.map((problem) => (
    <p key={problem} role="alert" className={`text-sm ${errorTextClass}`}>
      {problem}
    </p>
  ));

  if (phase !== "live") {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-3 text-center">
        <p className="max-w-md text-sm text-on-surface-variant">
          {practice
            ? "A call sends a test picture and tone, and shows what comes back. Your camera stays off until you turn it on."
            : "Calls can be tried with the practice peer only, so far."}
        </p>
        {problems}
        <button
          type="button"
          className={filledButtonClass}
          disabled={!live || !practice || phase === "starting"}
          onClick={() => void call.start()}
        >
          {phase === "starting" ? "Starting the call…" : "Start call"}
        </button>
      </div>
    );
  }

  const sending = camera === "sending";
  const checking = camera === "check";
  const has = (kind: MediaKind) => own?.getTracks().some((track) => track.kind === kind) ?? false;
  const noPicture = state.cameraStopped ? "Your camera is stopped" : "No camera";
  // Stopped by the user or by itself: both are started again by the same button.
  const pictureOff = !has("video");

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-3">
      {/* The pictures give up height first, so the buttons stay in view. */}
      <div className="flex min-h-24 flex-1 gap-2">
        {checking ? (
          <VideoTile title="Only you see this" stream={own} mirrored empty={has("video") ? undefined : noPicture} />
        ) : (
          <>
            <VideoTile
              title={sending ? "You send" : "Test picture, sent"}
              stream={sending ? own : state.picture}
              empty={sending && !has("video") ? noPicture : undefined}
            />
            <VideoTile title="Came back" stream={state.remote} muted={!hear} />
          </>
        )}
      </div>
      {problems}

      <div className="flex flex-wrap items-center gap-2">
        {camera === "off" || camera === "asking" ? (
          <button type="button" className={smallTonalButtonClass} disabled={camera === "asking"} onClick={() => void call.turnOn()}>
            {camera === "asking" ? "Waiting for permission…" : "Turn on camera and mic"}
          </button>
        ) : (
          <>
            {checking ? (
              <button type="button" className={filledButtonClass} onClick={() => void call.send()}>
                Send to the peer
              </button>
            ) : null}
            <button
              type="button"
              className={smallOutlinedButtonClass}
              disabled={!has("audio")}
              onClick={() => call.setMuted(!state.muted)}
            >
              {state.muted ? <Mic aria-hidden className="size-4" /> : <MicOff aria-hidden className="size-4" />}
              {state.muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              className={smallOutlinedButtonClass}
              onClick={() => void call.setCameraStopped(!pictureOff)}
            >
              {pictureOff ? <Video aria-hidden className="size-4" /> : <VideoOff aria-hidden className="size-4" />}
              {pictureOff ? "Start camera" : "Stop camera"}
            </button>
            <button type="button" className={smallOutlinedButtonClass} onClick={() => call.turnOff()}>
              {sending ? "Stop sending" : "Turn off"}
            </button>
          </>
        )}
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={hear} onChange={(event) => setHear(event.target.checked)} />
          Hear the peer
        </label>
        <button type="button" className={`${smallOutlinedButtonClass} ml-auto`} onClick={() => call.end()}>
          End call
        </button>
      </div>

      {checking || sending ? (
        <div className="flex flex-wrap gap-2">
          {(["video", "audio"] as const).map((kind) => (
            <DeviceSelect key={kind} kind={kind} state={state} onChoose={(id) => void call.choose(kind, id)} />
          ))}
        </div>
      ) : null}

      <Numbers numbers={state.numbers} />
    </div>
  );
}

function DeviceSelect({ kind, state, onChoose }: { kind: MediaKind; state: CallState; onChoose: (id: string) => void }) {
  const devices = state.devices.filter((device) => device.kind === `${kind}input`);
  const current = state.own?.getTracks().find((track) => track.kind === kind)?.getSettings?.().deviceId ?? "";
  const name = deviceName(kind);
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-0.5 text-label-l">
      {name === "camera" ? "Camera" : "Microphone"}
      <select
        value={current}
        disabled={devices.length === 0}
        onChange={(event) => onChoose(event.target.value)}
        className="h-8 min-w-0 rounded-lg border border-input-border bg-stream-well px-2 text-sm"
      >
        {current === "" ? <option value="">{devices.length === 0 ? `No ${name}` : `Choose a ${name}`}</option> : null}
        {devices.map((device, index) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label || `${name} ${index + 1}`}
          </option>
        ))}
      </select>
    </label>
  );
}

function Numbers({ numbers }: { numbers: CallNumbers }) {
  const show = (value: number | null, unit: string) => (value === null ? "–" : `${value} ${unit}`);
  const all = [
    ["Round trip", show(numbers.rttMs, "ms")],
    ["Loss", show(numbers.lossPercent, "%")],
    ["Jitter", show(numbers.jitterMs, "ms")],
    ["Video", show(numbers.videoKbps, "kbit/s")],
    ["Sound", show(numbers.audioKbps, "kbit/s")],
  ];
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1">
      {all.map(([label, value]) => (
        <div key={label} className="flex items-baseline gap-1.5 whitespace-nowrap">
          <dt className="text-xs text-on-surface-variant">{label}</dt>
          <dd className="text-sm tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
