import { Bell, Check, TriangleAlert, X } from "lucide-react";
import { memo, useCallback, useLayoutEffect, useRef } from "react";

import type { StreamRow } from "../../../../lib/ipc/stream";
import { shapePolygon, type ShapeName } from "../../services/shapes";

/** Cards drawn, newest first; Raw has all of them. */
const shownLimit = 100;

/** A shape of its own for each level, so colour only repeats it. */
function levelOf(level: string | null): { Icon: typeof Bell; shape: ShapeName; colour: string } {
  const name = level?.toLowerCase() ?? "";
  if (/error|fatal|critical/.test(name)) return { Icon: X, shape: "sun", colour: "var(--h-status5xx)" };
  if (/warn/.test(name)) return { Icon: TriangleAlert, shape: "tri", colour: "var(--h-status4xx)" };
  if (/success|ok/.test(name)) return { Icon: Check, shape: "cookie", colour: "var(--h-status2xx)" };
  return { Icon: Bell, shape: "flower", colour: "var(--h-status3xx)" };
}

type Notice = Extract<NonNullable<StreamRow["item"]>, { type: "notice" }>;

/** Memoised: a fast stream adds cards without redrawing the ones already there. */
const NoticeCard = memo(function NoticeCard({ row, item, selected, onSelect }: CardProps) {
  const { Icon, shape, colour } = levelOf(item.level);
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(row.sequence)}
        className="state-layer flex w-full items-center gap-4 rounded-[1.25rem] bg-stream-raise px-4.5 py-3.5 text-left aria-pressed:outline-2 aria-pressed:-outline-offset-2 aria-pressed:outline-on-surface"
      >
        <span
          aria-hidden
          className="grid size-11 shrink-0 place-items-center"
          style={{ background: `color-mix(in srgb, ${colour} 22%, var(--stream-pane))`, clipPath: shapePolygon(shape), color: colour }}
        >
          <Icon size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[0.9375rem] leading-5.5 font-semibold">{item.title}</span>
            <span className="shrink-0 font-mono text-xs tabular-nums">{(row.atMs / 1000).toFixed(1)} s</span>
          </span>
          <span className="line-clamp-2 text-sm break-words text-on-surface-variant">{item.text}</span>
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
      <ul aria-label="Notifications" className="flex flex-col gap-1.5">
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
