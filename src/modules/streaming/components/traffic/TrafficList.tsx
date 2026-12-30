import { ArrowDown, ArrowUp, MessageSquareText } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";

import { Avatar } from "../Avatar";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { useFollowing } from "../../hooks/useFollowing";
import { useWindowedRows } from "../../hooks/useWindowedRows";
import { seconds, typeOf } from "../../services/flow";
import { NewButton } from "./NewButton";
import { NoteIcon } from "./NoteIcon";

const rowHeight = 32;

function Icon({ row }: { row: StreamRow }) {
  if (row.kind === "comment") return <MessageSquareText size={14} aria-hidden className="shrink-0" />;
  if (row.kind !== "message") return <NoteIcon kind={row.kind} />;
  const Arrow = row.direction === "sent" ? ArrowUp : ArrowDown;
  return <Arrow size={14} role="img" aria-label={row.direction === "sent" ? "Sent" : "Received"} className="shrink-0" />;
}

interface Props {
  rows: StreamRow[];
  /** Names of the participants, when there are several. */
  people: string[];
  selected: number | null;
  onSelect: (sequence: number) => void;
}

/** One line for each message. Follows the newest until the reader scrolls up. */
export function TrafficList({ rows, people, selected, onSelect }: Props) {
  const { first, shown, height, setTop } = useWindowedRows(rows, rowHeight);
  const { scroller, unseen, follow, hold, onScrolled } = useFollowing(rows, height, (removed) => removed * rowHeight);

  const select = (sequence: number) => {
    hold();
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
  }, [scroller]);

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
          setTop(event.currentTarget.scrollTop);
          onScrolled(event.currentTarget, rowHeight);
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
              className={`state-layer absolute inset-x-2 flex cursor-pointer items-center gap-2 rounded-[0.625rem] px-2 text-xs ${
                selected === row.sequence ? "bg-stream-top" : ""
              }`}
              style={{ top: (first + offset) * rowHeight, height: rowHeight }}
            >
              <Icon row={row} />
              <span className="w-14 shrink-0 font-mono text-on-surface-variant tabular-nums">{seconds(row.atMs)}</span>
              {people[row.participant] === undefined ? null : (
                <span className="flex w-20 shrink-0 items-center gap-1">
                  <Avatar name={people[row.participant] ?? ""} index={row.participant} size={16} />
                  <span className="truncate">{people[row.participant]}</span>
                </span>
              )}
              <span className="max-w-20 shrink-0 truncate font-medium">{typeOf(row) ?? "connection"}</span>
              <span className="min-w-0 flex-1 truncate font-mono">{row.extract}</span>
              <span className="shrink-0 text-on-surface-variant tabular-nums">{row.size} B</span>
            </div>
          ))}
        </div>
      </div>
      <NewButton count={unseen} onClick={follow} />
    </div>
  );
}
