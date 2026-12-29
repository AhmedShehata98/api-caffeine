import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { fieldClass } from "../../../../components/forms";
import { separatorClass } from "../../../../components/separator";
import { searchStream } from "../../../../lib/ipc/stream";
import { useStreamTraffic, pullRows } from "../../store/traffic";
import { MessageDetail } from "./MessageDetail";
import { TrafficList, typeOf } from "./TrafficList";

interface Props {
  connectionId: string;
  session: number;
  /** The last row Rust holds; a change means there is something to pull. */
  head: number;
}

const chipClass =
  "state-layer h-7 max-w-40 shrink-0 truncate rounded-tag border border-input-border px-2 text-xs aria-pressed:border-transparent aria-pressed:bg-primary-container aria-pressed:text-on-primary-container";

/** Every message as it came, with filters by type and a search. */
export function TrafficView({ connectionId, session, head }: Props) {
  const entry = useStreamTraffic((s) => s.traffic[connectionId]);
  const traffic = entry?.session === session ? entry : undefined;
  const [type, setType] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ text: string; sequences: Set<number> } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void pullRows(connectionId, session);
  }, [connectionId, session, head]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Rust searches whole messages; the rows here hold one line of each.
  useEffect(() => {
    if (text === "") return undefined;
    let stale = false;
    void searchStream(connectionId, session, text).then((result) => {
      if (!stale && result.ok) setFound({ text, sequences: new Set(result.value) });
    });
    return () => {
      stale = true;
    };
  }, [connectionId, session, head, text]);

  const rows = traffic?.rows;
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows ?? []) {
      const name = typeOf(row);
      if (name !== null) map.set(name, (map.get(name) ?? 0) + 1);
    }
    return [...map];
  }, [rows]);
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (row) =>
          (type === null || typeOf(row) === type) &&
          (text === "" || (found?.text === text && found.sequences.has(row.sequence))),
      ),
    [rows, type, text, found],
  );
  const current = rows?.find((row) => row.sequence === selected);
  const dropped = traffic && traffic.first > 1 ? traffic.first - 1 : 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-outline-variant p-2">
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="group" aria-label="Filter by type">
          <button type="button" className={chipClass} aria-pressed={type === null} onClick={() => setType(null)}>
            All {rows?.length ?? 0}
          </button>
          {counts.map(([name, count]) => (
            <button
              key={name}
              type="button"
              title={name}
              className={chipClass}
              aria-pressed={type === name}
              onClick={() => setType(type === name ? null : name)}
            >
              {name} {count}
            </button>
          ))}
        </div>
        <label className="relative block w-56 shrink-0">
          <span className="sr-only">Search messages</span>
          <Search size={16} aria-hidden className="absolute top-3 left-3 text-on-surface-variant" />
          <input
            ref={searchInput}
            value={text}
            placeholder="Search (Ctrl+F)"
            onChange={(e) => setText(e.target.value)}
            className={`${fieldClass} pl-9`}
          />
        </label>
      </div>
      {dropped > 0 ? (
        <p className="border-b border-outline-variant px-3 py-1 text-xs text-on-surface-variant">
          {dropped === 1 ? "1 older message was" : `${dropped} older messages were`} dropped to limit memory.
        </p>
      ) : null}
      <Group orientation="vertical" className="min-h-0 flex-1">
        <Panel id="messages" minSize={80}>
          {shown.length === 0 ? (
            <p className="p-6 text-center text-sm text-on-surface-variant">
              {(rows?.length ?? 0) === 0 ? "No messages yet." : "No matching messages."}
            </p>
          ) : (
            <TrafficList key={`${type}/${text}`} rows={shown} selected={selected} onSelect={setSelected} />
          )}
        </Panel>
        {current ? (
          <>
            <Separator aria-label="Resize details" className={`${separatorClass} h-1`} />
            <Panel id="detail" defaultSize="45%" minSize={120}>
              <MessageDetail connectionId={connectionId} session={session} row={current} onClose={() => setSelected(null)} />
            </Panel>
          </>
        ) : null}
      </Group>
    </div>
  );
}
