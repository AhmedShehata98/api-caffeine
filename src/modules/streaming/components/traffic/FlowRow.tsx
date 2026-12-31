import type { StreamRow } from "../../../../lib/ipc/stream";
import { ackText, runSummary, type FlowItem } from "../../services/flow";
import { hopHeight, isPlain, laneOf, serverLane, type Hop } from "../../services/flowLayout";
import { Avatar, personColour } from "../Avatar";

const sentY = 8;

interface Segment {
  from: number;
  to: number;
  y: number;
  colour: string;
  label: string;
  state: Hop["state"];
  wide?: boolean;
}

/** Arrows between lanes. The labels are HTML, so the picture can stretch to the width. */
function Track({ segments, lanes, height }: { segments: Segment[]; lanes: number; height: number }) {
  const x = (lane: number) => ((lane + 0.5) * 100) / lanes;
  return (
    <span className="relative block w-full" style={{ height }}>
      <svg width="100%" height={height} aria-hidden className="block overflow-visible">
        {segments.map(({ from, to, y, colour, state, wide }) => {
          const stroke = state === "failed" ? "var(--h-status5xx)" : state === "waiting" ? "var(--c-outline)" : colour;
          const back = to > from ? -7 : 7;
          return (
            <g key={`${from}-${to}-${y}`} stroke={stroke} strokeLinecap="round" strokeLinejoin="round" fill="none">
              <line
                x1={`${x(from)}%`}
                x2={`${x(to)}%`}
                y1={y}
                y2={y}
                strokeWidth={wide ? 4 : 2}
                {...(state === "delivered" ? {} : { strokeDasharray: "3 5" })}
              />
              <circle cx={`${x(from)}%`} cy={y} r={3} fill={stroke} stroke="none" />
              <svg x={`${x(to)}%`} y={y} overflow="visible">
                <path d={state === "failed" ? "M-4-4 4 4M4-4-4 4" : `M${back}-4.5 0 0 ${back} 4.5`} strokeWidth={2.2} />
              </svg>
            </g>
          );
        })}
      </svg>
      {segments.map(({ from, to, y, label, state }) => (
        <span
          key={`${from}-${to}-${y}`}
          className={`absolute -translate-1/2 rounded-lg bg-(--row) px-1.5 text-[11px] leading-3.5 font-semibold whitespace-nowrap tabular-nums ${
            state === "failed" ? "text-status-5xx" : ""
          }`}
          style={{ left: `${(x(from) + x(to)) / 2}%`, top: y }}
        >
          {label}
        </span>
      ))}
    </span>
  );
}

interface Props {
  run: Extract<FlowItem, { kind: "run" }>;
  noun: string;
  remote: string;
  people: string[];
  startedAt: number;
  open: boolean;
  onToggle: () => void;
  answer: StreamRow | undefined;
  hops: Hop[];
  height: number;
}

export function FlowRow({ run, noun, remote, people, startedAt, open, onToggle, answer, hops, height }: Props) {
  const [first] = run.rows;
  if (!first) return null;
  const many = run.rows.length > 1;
  const sent = first.direction === "sent";
  const name = people[first.participant];
  const from = name === undefined ? (sent ? "From you," : `From ${remote.toLowerCase()},`) : `${sent ? "From" : "To"} ${name},`;
  const lanes = people.length > 0 ? people.length + 1 : 2;
  const colourOf = (participant: number, outward: boolean) =>
    people.length > 0 ? personColour(participant) : outward ? "var(--c-primary)" : "var(--h-status3xx)";
  const lane = laneOf(first.participant);
  const segments: Segment[] = [
    {
      from: sent ? lane : serverLane,
      to: sent ? serverLane : lane,
      y: sentY,
      colour: colourOf(first.participant, sent),
      label: many ? runSummary(run.type, run.rows, noun) : `${first.size} B`,
      state: "delivered",
      wide: many,
    },
    ...hops.map((hop) => ({
      from: serverLane,
      to: laneOf(hop.participant),
      y: sentY + hopHeight * (hop.level + 1),
      colour: colourOf(first.participant, false),
      label: hop.label,
      state: hop.state,
    })),
  ];
  const trackHeight = hopHeight * (1 + Math.max(0, ...hops.map((hop) => hop.level + 1)));
  return (
    <button
      type="button"
      aria-expanded={many ? open : undefined}
      aria-pressed={many ? undefined : open}
      onClick={onToggle}
      className={`state-layer flex w-full flex-col justify-center rounded-xl text-left text-[13px] leading-4.5 focus-visible:-outline-offset-2 ${
        open ? "[--row:var(--stream-raise)] bg-(--row)" : "[--row:var(--stream-pane)]"
      }`}
      style={{ height }}
    >
      <span className="flex w-full min-w-0 items-center gap-2 bg-(--row) px-2">
        {/* The name is what is on screen, after who sent it. */}
        <span className="sr-only">{from}</span>{" "}
        <span aria-hidden className="flex max-w-24 shrink-0 items-center gap-1 font-bold">
          {name === undefined ? null : <Avatar name={name} index={first.participant} size={16} />}
          <span className="truncate">{name ?? (sent ? "You" : remote)}</span>
        </span>
        <span className="max-w-28 shrink-0 truncate text-on-surface-variant">{run.type}</span>{" "}
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{first.extract}</span>{" "}
        {answer ? <span className="sr-only">{ackText(first, answer)} </span> : null}
        <time className="shrink-0 text-[11px] text-on-surface-variant tabular-nums">
          {new Date(startedAt + first.atMs).toLocaleTimeString()}
        </time>
      </span>
      {isPlain(run.rows) ? null : <Track segments={segments} lanes={lanes} height={trackHeight} />}
    </button>
  );
}
