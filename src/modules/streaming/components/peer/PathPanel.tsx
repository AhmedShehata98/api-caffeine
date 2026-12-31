import { Copy } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import { copyText } from "../../../../components/copy";
import type { StreamCandidate, StreamPair, StreamPairState, StreamPeer } from "../../../../lib/ipc/stream";
import { channelSummary, maskSdp, sdpSummary } from "../../services/peer";
import type { PeerSample } from "../../store/sessions";
import { segmentedListClass } from "../styles";
import { PeerSteps } from "./PeerSteps";

const pairStates: Record<StreamPairState, { label: string; tone: string }> = {
  inUse: { label: "In use", tone: "bg-status-2xx/16 text-status-2xx" },
  works: { label: "Works", tone: "bg-stream-top" },
  trying: { label: "Trying", tone: "bg-stream-top" },
  noAnswer: { label: "No answer", tone: "bg-status-5xx/15 text-status-5xx" },
  notTried: { label: "Not tried", tone: "bg-stream-top text-on-surface-variant" },
};

const kinds: Record<string, string> = { host: "local", srflx: "public (STUN)", prflx: "found on the way", relay: "relay (TURN)" };
const kind = (name: string) => kinds[name] ?? name;

/** A line over time; the newest value is said next to it. */
function Trend({ title, values, unit, digits }: { title: string; values: number[]; unit: string; digits: number }) {
  const top = Math.max(...values, 1e-9);
  const step = values.length > 1 ? 100 / (values.length - 1) : 100;
  const now = values.at(-1);
  return (
    <figure className="min-w-32 flex-1 rounded-2xl bg-stream-raise px-3 py-2">
      <figcaption className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-on-surface-variant">{title}</span>
        <span className="font-semibold whitespace-nowrap tabular-nums">
          {now === undefined ? "–" : `${now.toFixed(digits)} ${unit}`}
        </span>
      </figcaption>
      <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden className="mt-1 h-8 w-full">
        <polyline
          points={values.map((value, i) => `${i * step},${30 - (value / top) * 28}`).join(" ")}
          fill="none"
          stroke="var(--c-primary)"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </figure>
  );
}

/** Bytes a second between one report and the next, in kB. */
export const rates = (samples: PeerSample[]): number[] =>
  samples.slice(1).map((sample, i) => {
    const before = samples[i] ?? sample;
    const seconds = Math.max(0.001, (sample.at - before.at) / 1000);
    return Math.max(0, sample.sent + sample.received - before.sent - before.received) / 1000 / seconds;
  });

function Pair({ pair, candidates }: { pair: StreamPair; candidates: StreamCandidate[] }) {
  const state = pairStates[pair.state];
  const find = (address: string, local: boolean) => candidates.find((c) => c.local === local && c.address === address);
  const mine = find(pair.local, true);
  const theirs = find(pair.remote, false);
  return (
    <li>
      <div className="flex items-center gap-2 px-3.5 py-2">
        <span className="min-w-0 flex-1 text-xs">
          <span className="block truncate font-mono" title={`${pair.local} → ${pair.remote}`}>
            {pair.local} → {pair.remote}
          </span>
          {mine && theirs ? (
            <span className="block truncate text-on-surface-variant">
              {kind(mine.kind)} → {kind(theirs.kind)} · {mine.protocol}
            </span>
          ) : null}
        </span>
        <span className={`shrink-0 rounded-tag px-2 py-0.5 text-xs font-semibold ${state.tone}`}>{state.label}</span>
      </div>
    </li>
  );
}

function Description({ name, sdp }: { name: string; sdp: string | null }) {
  if (sdp === null) return null;
  const masked = maskSdp(sdp);
  return (
    <li>
      <details className="px-3.5 py-2">
        <summary className="text-sm font-semibold">
          {name}
          <span className="block truncate text-xs font-normal text-on-surface-variant">{sdpSummary(sdp)}</span>
        </summary>
        <pre tabIndex={0} aria-label={`Text of the ${name.toLowerCase()}`} className="mt-2 max-h-52 overflow-auto rounded-xl bg-stream-well p-3 font-mono text-xs">
          {masked}
        </pre>
        <button type="button" className={`${smallTextButtonClass} mt-1`} onClick={() => void copyText(masked, `${name} copied`)}>
          <Copy size={16} aria-hidden /> Copy without the password
        </button>
      </details>
    </li>
  );
}

/** How the two sides reach each other: the steps, every way tried, and the descriptions. */
export function PathPanel({ peer, samples }: { peer: StreamPeer | null; samples: PeerSample[] }) {
  if (peer === null) return <p className="p-6 text-center text-sm text-on-surface-variant">Connect to see the way.</p>;
  const relayMissing = !peer.candidates.some((c) => c.kind === "relay");
  return (
    <div tabIndex={0} role="group" aria-label="Path" className="flex h-full flex-col gap-3 overflow-y-auto p-3 focus-visible:-outline-offset-2">
      <div className="flex shrink-0 flex-wrap gap-2">
        <Trend title="Round trip" values={samples.flatMap((s) => s.rttMs ?? [])} unit="ms" digits={1} />
        <Trend title="Data" values={rates(samples)} unit="kB/s" digits={1} />
      </div>
      <PeerSteps peer={peer} />
      <section aria-label="Ways" className="shrink-0">
        <h2 className="px-1 pb-1 text-title-s">Ways</h2>
        <ul className={segmentedListClass}>
          {peer.pairs.map((pair) => (
            <Pair key={`${pair.local}/${pair.remote}`} pair={pair} candidates={peer.candidates} />
          ))}
          {peer.pairs.length === 0 ? (
            <li>
              <p className="px-3.5 py-3 text-xs text-on-surface-variant">No way has been tried yet.</p>
            </li>
          ) : null}
          {relayMissing ? (
            <li>
              <p className="px-3.5 py-3 text-xs text-on-surface-variant">
                No relay way. Without a TURN server, networks that block direct traffic cannot connect.
              </p>
            </li>
          ) : null}
        </ul>
      </section>
      {peer.channels.length > 0 ? (
        <section aria-label="Channels" className="shrink-0">
          <h2 className="px-1 pb-1 text-title-s">Channels</h2>
          <ul className={segmentedListClass}>
            {peer.channels.map((channel, index) => (
              // Told apart by place; two may share a name.
              // oxlint-disable-next-line react/no-array-index-key
              <li key={index}>
                <div className="flex items-center gap-2 px-3.5 py-2 text-xs">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-semibold">{channel.label}</span>
                    <span className="text-on-surface-variant"> · {channelSummary(channel)}</span>
                  </span>
                  <span className="shrink-0 text-on-surface-variant">{channel.open ? "Open" : "Closed"}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {peer.offer === null && peer.answer === null ? null : (
        <section aria-label="Offer and answer" className="shrink-0">
          <h2 className="px-1 pb-1 text-title-s">Offer and answer</h2>
          <ul className={segmentedListClass}>
            <Description name="Offer" sdp={peer.offer} />
            <Description name="Answer" sdp={peer.answer} />
          </ul>
        </section>
      )}
    </div>
  );
}
