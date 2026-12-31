/** What a call sends, saved with the connection (FR-85). */
export type VideoSize = "320x180" | "640x360" | "1280x720" | "1920x1080";
export type FrameRate = 10 | 15 | 30 | 60;
export type VideoCodec = "auto" | "VP8" | "VP9" | "H264" | "AV1";
export type CallDirection = "sendrecv" | "sendonly" | "recvonly";

export interface CallSettings {
  size: VideoSize;
  frameRate: FrameRate;
  codec: VideoCodec;
  direction: CallDirection;
  /** The running clock in the test picture. */
  clock: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
}

export const videoSizes: VideoSize[] = ["320x180", "640x360", "1280x720", "1920x1080"];
export const frameRates: FrameRate[] = [10, 15, 30, 60];
export const videoCodecs: VideoCodec[] = ["auto", "VP8", "VP9", "H264", "AV1"];
export const directions: { value: CallDirection; label: string }[] = [
  { value: "sendrecv", label: "Send and receive" },
  { value: "sendonly", label: "Send only" },
  { value: "recvonly", label: "Receive only" },
];

export const defaultCallSettings: CallSettings = {
  size: "640x360",
  frameRate: 30,
  codec: "auto",
  direction: "sendrecv",
  clock: true,
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

/** Anything unknown, as from a newer version, is the usual value. */
export function callSettingsFromJson(value: unknown): CallSettings {
  const row = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const usual = defaultCallSettings;
  return {
    size: videoSizes.find((size) => size === row["size"]) ?? usual.size,
    frameRate: frameRates.find((rate) => rate === row["frameRate"]) ?? usual.frameRate,
    codec: videoCodecs.find((codec) => codec === row["codec"]) ?? usual.codec,
    direction: directions.find((d) => d.value === row["direction"])?.value ?? usual.direction,
    clock: row["clock"] !== false,
    echoCancellation: row["echoCancellation"] !== false,
    noiseSuppression: row["noiseSuppression"] !== false,
    autoGainControl: row["autoGainControl"] !== false,
  };
}

export const sizeOf = (size: VideoSize): { width: number; height: number } => {
  const [width = 640, height = 360] = size.split("x").map(Number);
  return { width, height };
};

export const sizeLabel = (size: VideoSize): string => size.replace("x", " × ");

export const sends = (direction: CallDirection): boolean => direction !== "recvonly";
export const receives = (direction: CallDirection): boolean => direction !== "sendonly";

export function callSummary(settings: CallSettings): string {
  const codec = settings.codec === "auto" ? "any codec" : settings.codec;
  const direction = directions.find((d) => d.value === settings.direction)?.label.toLowerCase() ?? "";
  return `${sizeLabel(settings.size)}, ${settings.frameRate} a second, ${codec}, ${direction}`;
}
