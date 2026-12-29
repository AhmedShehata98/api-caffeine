import { CircleCheck, Info, OctagonAlert, TriangleAlert } from "lucide-react";
import { memo, useCallback, useLayoutEffect, useRef } from "react";

import type { StreamRow } from "../../../../lib/ipc/stream";

/** Cards drawn, newest first; Raw has all of them. */
const shownLimit = 100;

/** A shape of its own for each level, so colour only repeats it. */
function levelOf(level: string | null) {
  const name = level?.toLowerCase() ?? "";
  if (/error|fatal|critical/.test(name)) return { Icon: OctagonAlert, colour: "text-status-5xx" };
  if (/warn/.test(name)) return { Icon: TriangleAlert, colour: "text-status-4xx" };
  if (/success|ok/.test(name)) return { Icon: CircleCheck, colour: "text-status-2xx" };
  return { Icon: Info, colour: "text-status-3xx" };
}

type Notice = Extract<NonNullable<StreamRow["item"]>, { type: "notice" }>;

/** Memoised: a fast stream adds cards without redrawing the ones already there. */
const NoticeCard = memo(function NoticeCard({ row, item, selected, onSelect }: CardProps) {
  const { Icon, colour } = levelOf(item.level);
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(row.sequence)}
        className="state-layer flex w-full items-start gap-3 rounded-card bg-surface-container p-3 text-left aria-pressed:bg-secondary-container aria-pressed:text-on-secondary-container"
      >
        <Icon size={20} aria-hidden className={`shrink-0 ${colour}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{item.title}</span>
            <span className="shrink-0 font-mono text-xs tabular-nums">{(row.atMs / 1000).toFixed(1)} s</span>
          </span>
          <span className="line-clamp-2 text-sm break-words">{item.text}</span>
          {item.level ? <span className="sr-only">Level: {item.level}</span> : null}
        </span>
      </button>
    </li>
  );
});

interface CardProps {
  row: StreamRow;
  item: Notice;
  selected: boolean;
  onSelect: (sequence: number) => void;
}

interface Props {
  rows: StreamRow[];
  selected: number | null;
  onSelect: (sequence: number) => void;
}

export function NoticesPreview({ rows, selected, onSelect }: Props) {
  // The same function for every card, or memoising them does nothing.
  const latest = useRef(onSelect);
  useLayoutEffect(() => {
    latest.current = onSelect;
  });
  const pick = useCallback((sequence: number) => latest.current(sequence), []);
  const notices = rows.flatMap((row) => (row.item?.type === "notice" ? [{ row, item: row.item }] : []));
  const comments = rows.filter((row) => row.kind === "comment").length;
  return (
    <div className="flex flex-col gap-2">
      {comments > 0 ? (
        <p className="text-xs text-on-surface-variant">
          {comments === 1 ? "1 comment, such as a keep-alive, is" : `${comments} comments, such as keep-alives, are`} not shown.
        </p>
      ) : null}
      <ul aria-label="Notifications" className="flex flex-col gap-1">
        {notices
          .slice(-shownLimit)
          .toReversed()
          .map(({ row, item }) => (
            <NoticeCard key={row.sequence} row={row} item={item} selected={row.sequence === selected} onSelect={pick} />
          ))}
      </ul>
    </div>
  );
}
