/** A picture with a running clock and a quiet tone, so a call can be tried with no camera. */
export interface TestSource {
  video: MediaStreamTrack | null;
  audio: MediaStreamTrack | null;
  stop: () => void;
}

import { sizeOf, type CallSettings } from "./settings";

export function createTestSource(settings: CallSettings): TestSource {
  const { width, height } = sizeOf(settings.size);
  const { frameRate } = settings;
  // Drawn for 640 wide and scaled to the chosen size.
  const scale = width / 640;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const paint = canvas.getContext("2d");
  let frame = 0;
  const draw = () => {
    if (!paint) return;
    frame += 1;
    // Test card colours, sent as video: not part of the app's theme.
    const bars = ["white", "yellow", "cyan", "lime", "magenta", "red", "blue"];
    bars.forEach((colour, index) => {
      paint.fillStyle = colour;
      paint.fillRect((index * width) / bars.length, 0, width / bars.length + 1, height);
    });
    paint.fillStyle = "black";
    paint.fillRect(0, height - 96 * scale, width, 96 * scale);
    paint.fillRect((frame * 8 * scale) % width, height - 112 * scale, 16 * scale, 16 * scale);
    paint.fillStyle = "white";
    paint.font = `${48 * scale}px monospace`;
    paint.textAlign = "center";
    if (!settings.clock) return;
    const now = new Date();
    paint.fillText(
      `${now.toLocaleTimeString([], { hour12: false })}.${String(now.getMilliseconds()).padStart(3, "0")}`,
      width / 2,
      height - 32 * scale,
    );
  };
  draw();
  const timer = window.setInterval(draw, 1000 / frameRate);
  const video = canvas.captureStream(frameRate).getVideoTracks()[0] ?? null;

  const sound = new AudioContext();
  const tone = sound.createOscillator();
  const volume = sound.createGain();
  volume.gain.value = 0.1;
  const output = sound.createMediaStreamDestination();
  tone.frequency.value = 440;
  tone.connect(volume).connect(output);
  tone.start();
  const audio = output.stream.getAudioTracks()[0] ?? null;

  return {
    video,
    audio,
    stop: () => {
      window.clearInterval(timer);
      video?.stop();
      audio?.stop();
      tone.stop();
      void sound.close();
    },
  };
}
