import { ArrowDown, ArrowUp, ChevronsDown, MessageSquareText, Plug } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { smallFilledButtonClass } from "../../../../components/buttons";
import { listRowSelectedClass } from "../../../../components/list";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { useWindowedRows } from "../../hooks/useWindowedRows";

const rowHeight = 32;

export const typeOf = (row: StreamRow): string | null =>
  row.kind === "message" ? (row.event ?? "message") : row.kind === "comment" ? "comment" : null;

const time = (ms: number) => `${(ms / 1000).toFixed(3)} s`;

function Icon({ row }: { row: StreamRow }) {
  if (row.kind === "comment") return <MessageSquareText size={14} aria-hidden className="shrink-0" />;
  if (row.kind !== "message") return <Plug size={14} aria-hidden className="shrink-0 text-status-4xx" />;
  const Arrow = row.direction === "sent" ? ArrowUp : ArrowDown;
  return <Arrow size={14} role="img" aria-label={row.direction === "sent" ? "Sent" : "Received"} className="shrink-0" />;
}

interface Props {
  rows: StreamRow[];
  selected: number | null;
  onSelect: (sequence: number) => void;
}

/** One line for each message. Follows the newest until the reader scrolls up. */
export function TrafficList({ rows, selected, onSelect }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [following, setFollowing] = useState(true);
  /** The newest row when the reader stopped following. */
  const [seen, setSeen] = useState(0);
  const { first, shown, height, setTop } = useWindowedRows(rows, rowHeight);
  const last = rows.at(-1)?.sequence ?? 0;
  const unseen = following ? 0 : rows.filter((r) => r.sequence > seen).length;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (following && element) element.scrollTop = element.scrollHeight;
  }, [following, height]);

  // Dropped rows leave from the top; the reader's place must not move with them.
  const oldest = rows[0]?.sequence ?? 0;
  const previous = useRef(oldest);
  useEffect(() => {
    const element = scroller.current;
    if (!following && element && oldest > previous.current) element.scrollTop -= (oldest - previous.current) * rowHeight;
    previous.current = oldest;
  }, [following, oldest]);

  // Reading a message stops the list from moving under the reader.
  const select = (sequence: number) => {
    if (following) {
      setFollowing(false);
      setSeen(last);
    }
    onSelect(sequence);
  };

  /** The details pane opens below and takes room, so the chosen row is brought back into view. */
  const reveal = useRef(() => {});
  useLayoutEffect(() => {
    reveal.current = () => {
      const element = scroller.current;
      const index = rows.findIndex((r) => r.sequence === selected);
      if (!element || index === -1 || element.clientHeight === 0) return;
      const top = index * rowHeight;
      if (top < element.scrollTop) element.scrollTop = top;
      else if (top + rowHeight > element.scrollTop + element.clientHeight) element.scrollTop = top + rowHeight - element.clientHeight;
    };
  });
  useEffect(() => {
    reveal.current();
  }, [selected]);
  useEffect(() => {
    if (!scroller.current || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(() => reveal.current());
    observer.observe(scroller.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="relative h-full min-h-0">
      <div
        ref={scroller}
        tabIndex={0}
        role="listbox"
        aria-label="Messages"
        aria-activedescendant={selected !== null && shown.some((r) => r.sequence === selected) ? `message-${selected}` : undefined}
        className="h-full overflow-y-auto focus-visible:-outline-offset-2"
        onScroll={(event) => {
          const element = event.currentTarget;
          setTop(element.scrollTop);
          const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < rowHeight;
          // Scrolling down to the end starts following again.
          if (atEnd === following) return;
          setFollowing(atEnd);
          if (!atEnd) setSeen(last);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const at = rows.findIndex((r) => r.sequence === selected);
          const step = event.key === "ArrowDown" ? 1 : -1;
          const next = rows[at === -1 ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, at + step))];
          if (next) select(next.sequence);
        }}
      >
        <div role="presentation" className="relative" style={{ height }}>
          {shown.map((row, offset) => (
            <div
              key={row.sequence}
              id={`message-${row.sequence}`}
              role="option"
              aria-selected={selected === row.sequence}
              aria-posinset={first + offset + 1}
              aria-setsize={rows.length}
              onClick={() => select(row.sequence)}
              className={`state-layer absolute inset-x-0 flex cursor-pointer items-center gap-2 px-3 text-xs ${
                selected === row.sequence ? listRowSelectedClass : ""
              }`}
              style={{ top: (first + offset) * rowHeight, height: rowHeight }}
            >
              <span className="w-18 shrink-0 text-right font-mono tabular-nums">{time(row.atMs)}</span>
              <Icon row={row} />
              <span className="w-24 shrink-0 truncate">{typeOf(row) ?? "connection"}</span>
              <span className="min-w-0 flex-1 truncate font-mono">{row.extract}</span>
            </div>
          ))}
        </div>
      </div>
      {unseen > 0 ? (
        <button
          type="button"
          className={`${smallFilledButtonClass} absolute right-4 bottom-3 shadow-level-2`}
          onClick={() => setFollowing(true)}
        >
          <ChevronsDown size={16} aria-hidden /> {unseen} new
        </button>
      ) : null}
    </div>
  );
}
