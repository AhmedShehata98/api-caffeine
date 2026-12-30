import { ArrowLeft, ArrowRight } from "lucide-react";
import { useState } from "react";

import { Avatar } from "../Avatar";
import { listRowSelectedClass } from "../../../../components/list";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { useFollowing } from "../../hooks/useFollowing";
import { ackText, runSummary, seconds, toFlow, type FlowItem } from "../../services/flow";
import { NewButton } from "./NewButton";
import { NoteIcon } from "./NoteIcon";

const rowHeight = 44;
const chunkHeight = 24;
/** Messages listed in an open run; Raw has all of them. */
const chunkLimit = 100;
/** Items drawn around the scroll position. */
const windowItems = 50;

interface Props {
  rows: StreamRow[];
  /** What was sent to open the stream. */
  request: string;
  /** What several messages in a row are called. */
  noun: string;
  /** Names of the participants, when there are several: each has a lane. */
  people: string[];
  selected: number | null;
  onSelect: (sequence: number | null) => void;
  /** The acknowledgement of each sent event, by the event's row. */
  answers: ReadonlyMap<number, StreamRow>;
}

/** The server's lane is second, after the first participant's. */
const serverLane = 1;
const laneOf = (participant: number): number => (participant === 0 ? 0 : participant + 1);

/** An arrow between a participant's lane and the server's. */
function LaneArrow({ sent, lane, lanes }: { sent: boolean; lane: number; lanes: number }) {
  const [from, to] = sent ? [lane, serverLane] : [serverLane, lane];
  const left = ((Math.min(from, to) + 0.5) * 100) / lanes;
  const width = (Math.abs(from - to) * 100) / lanes;
  return (
    <span aria-hidden className="relative h-3.5 min-w-0 flex-1">
      <span
        className={`absolute inset-y-0 flex items-center ${sent ? "text-primary" : "text-outline"}`}
        style={{ left: `${left}%`, width: `${width}%` }}
      >
        {to < from ? <ArrowLeft size={14} className="-mr-1 shrink-0" /> : null}
        <span className="h-px flex-1 bg-current" />
        {to > from ? <ArrowRight size={14} className="-ml-1 shrink-0" /> : null}
      </span>
    </span>
  );
}

type Run = Extract<FlowItem, { kind: "run" }>;

/** An arrow between your lane and the server's, pointing the way the message went. */
function Arrow({ sent }: { sent: boolean }) {
  return (
    <span aria-hidden className={`flex min-w-6 flex-1 items-center ${sent ? "text-primary" : "text-outline"}`}>
      {sent ? null : <ArrowLeft size={14} className="-mr-1 shrink-0" />}
      <span className="h-px flex-1 bg-current" />
      {sent ? <ArrowRight size={14} className="-ml-1 shrink-0" /> : null}
    </span>
  );
}

interface RunProps {
  run: Run;
  noun: string;
  people: string[];
  open: boolean;
  onToggle: () => void;
  answer: StreamRow | undefined;
}

function RunRow({ run, noun, people, open, onToggle, answer }: RunProps) {
  const [first] = run.rows;
  if (!first) return null;
  const many = run.rows.length > 1;
  const text = many ? runSummary(run.type, run.rows, noun) : first.extract;
  const sent = first.direction === "sent";
  const name = people[first.participant];
  const from = name === undefined ? (sent ? "From you," : "From server,") : `${sent ? "From" : "To"} ${name},`;
  return (
    <button
      type="button"
      aria-expanded={many ? open : undefined}
      aria-pressed={many ? undefined : open}
      onClick={onToggle}
      className={`state-layer flex w-full flex-col justify-center px-3 text-left text-xs ${open ? listRowSelectedClass : ""}`}
      style={{ height: rowHeight }}
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        {/* The name is what is on screen, after who sent it. */}
        <span className="sr-only">{from}</span>{" "}
        {name === undefined ? null : (
          <span aria-hidden className="flex max-w-24 shrink-0 items-center gap-1 font-medium">
            <Avatar name={name} index={first.participant} size={16} />
            <span className="truncate">{name}</span>
          </span>
        )}
        <span className="max-w-32 shrink-0 truncate text-on-surface-variant">{run.type}</span>{" "}
        <span className="min-w-0 flex-1 truncate font-mono">{text}</span>{" "}
        {answer ? (
          <span className={`shrink-0 font-mono ${answer.kind === "ack" ? "text-status-2xx" : "text-status-4xx"}`}>
            {ackText(first, answer)}
          </span>
        ) : null}
      </span>
      <span className="flex w-full items-center gap-2">
        {name === undefined ? (
          <Arrow sent={sent} />
        ) : (
          <LaneArrow sent={sent} lane={laneOf(first.participant)} lanes={people.length + 1} />
        )}
        <span className="w-16 shrink-0 text-right font-mono text-on-surface-variant tabular-nums">
          {seconds(first.atMs)}
        </span>
      </span>
    </button>
  );
}

/** One row for each exchange between you and the server, oldest first. */
export function FlowList({ rows, request, noun, people, selected, onSelect, answers }: Props) {
  const items = toFlow(rows, new Set([...answers.values()].map((answer) => answer.sequence)));
  const openAt = items.findIndex((item) => item.kind === "run" && item.rows.some((r) => r.sequence === selected));
  const openItem = items[openAt];
  const chunks = openItem?.kind === "run" && openItem.rows.length > 1 ? openItem.rows : [];
  const listed = chunks.slice(0, chunkLimit);
  const extra = listed.length * chunkHeight + (chunks.length > chunkLimit ? chunkHeight : 0);
  const height = items.length * rowHeight + extra;

  const [top, setTop] = useState(0);
  const past = openAt >= 0 && top > (openAt + 1) * rowHeight ? Math.min(extra, top - (openAt + 1) * rowHeight) : 0;
  let first = Math.max(0, Math.min(Math.floor((top - past) / rowHeight) - 5, items.length - windowItems / 2));
  // The open run stays drawn while its list of messages is on screen.
  if (openAt >= 0 && first > openAt && top < (openAt + 1) * rowHeight + extra) first = openAt;
  const shown = items.slice(first, first + windowItems);
  const offsetOf = (index: number) => index * rowHeight + (openAt >= 0 && index > openAt ? extra : 0);

  const { scroller, unseen, follow, hold, onScrolled } = useFollowing(rows, height, (removed) =>
    // Runs make rows and items differ; a dropped row moves the reader by less than a row.
    Math.min(removed, 1) * rowHeight,
  );

  const select = (sequence: number | null) => {
    hold();
    onSelect(sequence);
  };

  const [alice, ...others] = people;
  const lanes = alice === undefined ? null : [alice, null, ...others];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {lanes ? (
        <div className="flex items-center gap-2 border-b border-outline-variant px-3 py-1 text-xs">
          <div className="flex min-w-0 flex-1">
            {lanes.map((name, lane) => (
              <span
                key={lane}
                className="flex min-w-0 flex-1 items-center justify-center gap-1 font-medium"
                title={name ?? request}
              >
                {name === null ? null : <Avatar name={name} index={lane === 0 ? 0 : lane - 1} size={16} />}
                <span className="truncate">{name ?? "Server"}</span>
              </span>
            ))}
          </div>
          <span className="w-16 shrink-0" />
        </div>
      ) : (
      <div className="flex items-center gap-2 border-b border-outline-variant px-3 py-1 text-xs">
        <span className="shrink-0 font-medium">You</span>
        <span className="flex min-w-0 flex-1 items-center gap-1 text-on-surface-variant">
          <span className="truncate font-mono" title={request}>
            {request}
          </span>
          <ArrowRight size={14} aria-hidden className="shrink-0" />
        </span>
        <span className="shrink-0 font-medium">Server</span>
      </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          tabIndex={0}
          aria-label="Flow"
          role="region"
          className="h-full overflow-y-auto focus-visible:-outline-offset-2"
          onScroll={(event) => {
            setTop(event.currentTarget.scrollTop);
            onScrolled(event.currentTarget, rowHeight);
          }}
        >
          <ul className="relative" style={{ height }}>
            {shown.map((item, index) => (
              <li key={item.key} className="absolute inset-x-0" style={{ top: offsetOf(first + index) }}>
                {item.kind === "run" ? (
                  <RunRow
                    run={item}
                    noun={noun}
                    people={people}
                    answer={answers.get(item.rows[0]?.sequence ?? -1)}
                    open={first + index === openAt}
                    onToggle={() => select(first + index === openAt ? null : (item.rows[0]?.sequence ?? null))}
                  />
                ) : item.kind === "quiet" ? (
                  <p className="flex items-center justify-center text-xs text-on-surface-variant" style={{ height: rowHeight }}>
                    {(item.ms / 1000).toFixed(1)} s quiet
                  </p>
                ) : (
                  <p className="flex items-center justify-center gap-2 px-3 text-xs" style={{ height: rowHeight }}>
                    <NoteIcon kind={item.row.kind} />
                    <span className="truncate">
                      {people[item.row.participant] === undefined ? "" : `${people[item.row.participant]} · `}
                      {item.row.extract}
                      {item.row.retryMs === null ? "" : ` · ${(item.row.retryMs / 1000).toFixed(1)} s`}
                      {item.row.eventId === null ? "" : ` · after ID ${item.row.eventId}`}
                    </span>
                  </p>
                )}
                {first + index === openAt && listed.length > 0 ? (
                  <ul aria-label="Messages in this row">
                    {listed.map((row) => (
                      <li key={row.sequence} style={{ height: chunkHeight }}>
                        <button
                          type="button"
                          aria-pressed={row.sequence === selected}
                          onClick={() => select(row.sequence)}
                          className="state-layer flex h-full w-full items-center gap-2 pr-3 pl-8 text-left font-mono text-xs aria-pressed:bg-surface-highest"
                        >
                          <span className="shrink-0 text-on-surface-variant tabular-nums">{seconds(row.atMs)}</span>
                          <span className="min-w-0 flex-1 truncate">{row.extract}</span>
                        </button>
                      </li>
                    ))}
                    {chunks.length > chunkLimit ? (
                      <li className="pl-8 text-xs text-on-surface-variant" style={{ height: chunkHeight }}>
                        {chunks.length - chunkLimit} more in Raw
                      </li>
                    ) : null}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
        <NewButton count={unseen} onClick={follow} />
      </div>
    </div>
  );
}
