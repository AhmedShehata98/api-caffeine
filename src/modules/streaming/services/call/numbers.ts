/** How a call is doing, as far as `getStats` says; `null` until it is known. */
export interface CallNumbers {
  rttMs: number | null;
  lossPercent: number | null;
  jitterMs: number | null;
  videoKbps: number | null;
  audioKbps: number | null;
  /** The video codec in use, such as "VP8". */
  codec: string | null;
}

export const noNumbers: CallNumbers = { rttMs: null, lossPercent: null, jitterMs: null, videoKbps: null, audioKbps: null, codec: null };

/** What one report gave, kept to work out rates from the next. */
export interface Totals {
  atMs: number;
  videoBytes: number;
  audioBytes: number;
}

type Stat = Record<string, unknown>;

const number = (stat: Stat, key: string): number | null => (typeof stat[key] === "number" ? (stat[key] as number) : null);

/** Reads a report of the calling side. The rates are of what came back, or of what is sent when only sending. */
export function readNumbers(
  stats: Iterable<Stat>,
  before: Totals | null,
  atMs: number,
  sendOnly = false,
): { numbers: CallNumbers; totals: Totals } {
  const totals: Totals = { atMs, videoBytes: 0, audioBytes: 0 };
  let rtt: number | null = null;
  let jitter: number | null = null;
  let lost = 0;
  let got = 0;
  const codecs = new Map<unknown, string>();
  let codecId: unknown = null;
  for (const stat of stats) {
    if (stat["type"] === "codec" && typeof stat["mimeType"] === "string") {
      codecs.set(stat["id"], stat["mimeType"].replace(/^video\//i, ""));
    }
    // Sending only, there is nothing coming in to read it from.
    if ((stat["type"] === "inbound-rtp" || stat["type"] === "outbound-rtp") && stat["kind"] === "video") {
      codecId = stat["codecId"] ?? codecId;
    }
    if (stat["type"] === "candidate-pair" && stat["state"] === "succeeded" && stat["nominated"] === true) {
      rtt = number(stat, "currentRoundTripTime") ?? rtt;
    }
    if (sendOnly && stat["type"] === "outbound-rtp") {
      const sent = number(stat, "bytesSent") ?? 0;
      if (stat["kind"] === "video") totals.videoBytes += sent;
      else totals.audioBytes += sent;
    }
    if (stat["type"] !== "inbound-rtp") continue;
    lost += Math.max(0, number(stat, "packetsLost") ?? 0);
    got += number(stat, "packetsReceived") ?? 0;
    const bytes = number(stat, "bytesReceived") ?? 0;
    if (stat["kind"] === "video") totals.videoBytes += bytes;
    else {
      totals.audioBytes += bytes;
      // Sound has the steadier clock, so its jitter says most about the way.
      jitter = number(stat, "jitter") ?? jitter;
    }
  }
  const seconds = before ? (atMs - before.atMs) / 1000 : 0;
  const rate = (now: number, then: number) => (seconds > 0 ? Math.max(0, Math.round(((now - then) * 8) / 1000 / seconds)) : null);
  return {
    numbers: {
      rttMs: rtt === null ? null : Math.round(rtt * 1000),
      lossPercent: lost + got === 0 ? null : Math.round((lost / (lost + got)) * 1000) / 10,
      jitterMs: jitter === null ? null : Math.round(jitter * 1000),
      videoKbps: before ? rate(totals.videoBytes, before.videoBytes) : null,
      audioKbps: before ? rate(totals.audioBytes, before.audioBytes) : null,
      codec: codecs.get(codecId) ?? null,
    },
    totals,
  };
}
