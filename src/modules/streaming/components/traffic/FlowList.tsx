import { Server } from "lucide-react";
import { useState } from "react";

import type { StreamRow } from "../../../../lib/ipc/stream";
import { useFollowing } from "../../hooks/useFollowing";
import { exchangesOf, type Delivery } from "../../services/delivery";
import { seconds, toFlow, type FlowItem } from "../../services/flow";
import { arrowHeight, heightOf, hopsOf, indexAt, layoutOf, serverLane } from "../../services/flowLayout";
import { Avatar } from "../Avatar";
import { FlowRow } from "./FlowRow";
import { NewButton } from "./NewButton";
import { NoteIcon } from "./NoteIcon";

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
  /** What became of each sent message for the others. */
  deliveries: ReadonlyMap<number, Delivery[]>;
  startedAt: number;
  /** What the other side is called. */
  remote?: string;
}

/** A row about the connection itself, or a silence. */
function NoteRow({ item, people }: { item: Exclude<FlowItem, { kind: "run" }>; people: string[] }) {
  if (item.kind === "quiet") {
    return (
      <p className="flex h-7 items-center justify-center">
        <span className="rounded-[0.625rem] bg-stream-well px-2.5 text-xs leading-5 text-on-surface-variant">
          {(item.ms / 1000).toFixed(1)} s quiet
        </span>
      </p>
    );
  }
  const { row } = item;
  return (
    <p className="flex h-7 items-center justify-center gap-1.5 bg-stream-pane px-2 text-xs text-on-surface-variant">
      <NoteIcon kind={row.kind} />
      <span className="truncate">
        {people[row.participant] === undefined ? "" : `${people[row.participant]} · `}
        {row.extract}
        {row.retryMs === null ? "" : ` · ${(row.retryMs / 1000).toFixed(1)} s`}
        {row.eventId === null ? "" : ` · after ID ${row.eventId}`}
      </span>
    </p>
  );
}

/** Who each lane belongs to, over the lane. */
function LaneHeads({ people, request, remote }: { people: string[]; request: string; remote: string }) {
  const [alice, ...others] = people;
  const lanes = [alice ?? "You", null, ...others];
  return (
    <div className="shrink-0 px-3 py-2 text-xs font-semibold">
      <div className="flex">
        {lanes.map((name, lane) => (
          <span key={lane} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={name ?? request}>
            {name === null ? (
              <span aria-hidden className="grid size-6 place-items-center rounded-lg bg-stream-top">
                <Server size={14} />
              </span>
            ) : (
              <Avatar name={name} index={lane === 0 ? 0 : lane - 1} size={24} />
            )}
            <span className="max-w-full truncate">{name ?? remote}</span>
          </span>
        ))}
      </div>
      {people.length > 0 ? null : (
        <p className="truncate text-center font-mono font-normal text-on-surface-variant" title={request}>
          {request}
        </p>
      )}
    </div>
  );
}

/** One row for each exchange between you and the server, oldest first. */
export function FlowList({ rows, request, noun, remote = "Server", people, selected, onSelect, answers, deliveries, startedAt }: Props) {
  const exchanges = new Map(exchangesOf(rows).sent.map((one) => [one.row.sequence, one.copies]));
  /** Which row shows each copy. */
  const rowOf = new Map<number, number>();
  for (const [sequence, copies] of exchanges) {
    for (const copy of copies.values()) rowOf.set(copy.sequence, sequence);
  }
  const paired = new Set([...rowOf.keys(), ...[...answers.values()].map((answer) => answer.sequence)]);
  const solo = new Set([...exchanges].filter(([, copies]) => copies.size > 0).map(([sequence]) => sequence));
  const items = toFlow(rows, paired, solo);
  const hops = items.map((item) => {
    const row = item.kind === "run" ? item.rows[0] : undefined;
    return row ? hopsOf(row, exchanges.get(row.sequence), deliveries.get(row.sequence), answers.get(row.sequence)) : [];
  });
  const heights = items.map((item, i) => heightOf(item, hops[i] ?? []));
  const offsets = layoutOf(heights);

  const chosen = selected === null ? null : (rowOf.get(selected) ?? selected);
  const openAt = items.findIndex((item) => item.kind === "run" && item.rows.some((r) => r.sequence === chosen));
  const openItem = items[openAt];
  const chunks = openItem?.kind === "run" && openItem.rows.length > 1 ? openItem.rows : [];
  const listed = chunks.slice(0, chunkLimit);
  const extra = listed.length * chunkHeight + (chunks.length > chunkLimit ? chunkHeight : 0);
  const height = (offsets.at(-1) ?? 0) + extra;

  const [top, setTop] = useState(0);
  const openEnd = offsets[openAt + 1] ?? 0;
  const past = openAt >= 0 && top > openEnd ? Math.min(extra, top - openEnd) : 0;
  let first = Math.max(0, Math.min(indexAt(offsets, top - past) - 5, items.length - windowItems / 2));
  // The open run stays drawn while its list of messages is on screen.
  if (openAt >= 0 && first > openAt && top < openEnd + extra) first = openAt;
  const shown = items.slice(first, first + windowItems);
  const offsetOf = (index: number) => (offsets[index] ?? 0) + (openAt >= 0 && index > openAt ? extra : 0);

  const { scroller, unseen, follow, hold, onScrolled } = useFollowing(rows, height, (removed) =>
    // Runs make rows and items differ; a dropped row moves the reader by less than a row.
    Math.min(removed, 1) * arrowHeight,
  );

  const select = (sequence: number | null) => {
    hold();
    onSelect(sequence);
  };

  const lanes = people.length > 0 ? people.length + 1 : 2;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <LaneHeads people={people} request={request} remote={remote} />
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          tabIndex={0}
          aria-label="Flow"
          role="region"
          // No scrollbar: the lanes must stay under their heads.
          className="h-full overflow-y-auto px-3 [scrollbar-width:none] focus-visible:-outline-offset-2"
          onScroll={(event) => {
            setTop(event.currentTarget.scrollTop);
            onScrolled(event.currentTarget, arrowHeight);
          }}
        >
          <div className="relative min-h-full" style={{ height }}>
            <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
              {Array.from({ length: lanes }, (_, lane) => (
                <line
                  key={lane}
                  x1={`${((lane + 0.5) * 100) / lanes}%`}
                  x2={`${((lane + 0.5) * 100) / lanes}%`}
                  y1="0"
                  y2="100%"
                  strokeDasharray="1 5"
                  strokeLinecap="round"
                  strokeWidth={lane === serverLane ? 2 : 1.5}
                  className="stroke-outline"
                />
              ))}
            </svg>
            <ul className="relative" style={{ height }}>
              {shown.map((item, index) => {
                const at = first + index;
                return (
                  <li key={item.key} className="absolute inset-x-0" style={{ top: offsetOf(at) }}>
                    {item.kind === "run" ? (
                      <FlowRow
                        run={item}
                        noun={noun}
                        remote={remote}
                        people={people}
                        startedAt={startedAt}
                        answer={answers.get(item.rows[0]?.sequence ?? -1)}
                        hops={hops[at] ?? []}
                        height={heights[at] ?? arrowHeight}
                        open={at === openAt}
                        onToggle={() => select(at === openAt ? null : (item.rows[0]?.sequence ?? null))}
                      />
                    ) : (
                      <NoteRow item={item} people={people} />
                    )}
                    {at === openAt && listed.length > 0 ? (
                      <ul aria-label="Messages in this row" className="bg-stream-pane">
                        {listed.map((row) => (
                          <li key={row.sequence} style={{ height: chunkHeight }}>
                            <button
                              type="button"
                              aria-pressed={row.sequence === selected}
                              onClick={() => select(row.sequence)}
                              className="state-layer flex h-full w-full items-center gap-2 rounded-lg pr-2 pl-4 text-left font-mono text-xs aria-pressed:bg-stream-raise"
                            >
                              <span className="shrink-0 text-on-surface-variant tabular-nums">{seconds(row.atMs)}</span>
                              <span className="min-w-0 flex-1 truncate">{row.extract}</span>
                            </button>
                          </li>
                        ))}
                        {chunks.length > chunkLimit ? (
                          <li className="pl-4 text-xs text-on-surface-variant" style={{ height: chunkHeight }}>
                            {chunks.length - chunkLimit} more in Raw
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <NewButton count={unseen} onClick={follow} />
      </div>
    </div>
  );
}
