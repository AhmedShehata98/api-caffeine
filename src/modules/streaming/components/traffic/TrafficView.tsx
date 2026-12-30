import { Search } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { fieldClass } from "../../../../components/forms";
import { separatorClass } from "../../../../components/separator";
import { tabClass, tabListClass } from "../../../../components/tabs";
import { searchStream } from "../../../../lib/ipc/stream";
import { useStreamTraffic } from "../../store/traffic";
import { acknowledgements, typeOf } from "../../services/flow";
import type { MessageFormat } from "../../services/models";
import { rowsAt } from "../../services/timeline";
import { FlowList } from "./FlowList";
import { MessageDetail } from "./MessageDetail";
import { TrafficList } from "./TrafficList";

interface Props {
  connectionId: string;
  session: number;
  /** The last row Rust holds; a change means there is something to pull. */
  head: number;
  /** What was sent to open the stream. */
  request: string;
  /** Keeps a message of the list with the connection; only a WebSocket has saved messages. */
  onSaveMessage?: (format: MessageFormat, text: string) => void;
  /** What several messages in a row are called. */
  noun: string;
  /** Names of the participants, when there are several. */
  people?: string[];
  tab: TrafficTab;
  onTab: (tab: TrafficTab) => void;
  selected: number | null;
  onSelect: (sequence: number | null) => void;
  /** Rows after this moment are left out; `null` is now. */
  moment: number | null;
}

export type TrafficTab = "flow" | "raw";

const chipClass =
  "state-layer h-7 max-w-40 shrink-0 truncate rounded-tag border border-input-border px-2 text-xs aria-pressed:border-transparent aria-pressed:bg-primary-container aria-pressed:text-on-primary-container";

/** The traffic as a flow between the two sides, or every message as it came. */
export function TrafficView({ connectionId, session, head, request, noun, people = [], onSaveMessage, tab, onTab, selected, onSelect, moment }: Props) {
  const entry = useStreamTraffic((s) => s.traffic[connectionId]);
  const traffic = entry?.session === session ? entry : undefined;
  const [type, setType] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ text: string; sequences: Set<number> } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);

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

  const all = traffic?.rows;
  const rows = useMemo(() => all && rowsAt(all, moment), [all, moment]);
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
  // From every row: a filter must not hide an event's answer.
  const answers = useMemo(() => acknowledgements(rows ?? []), [rows]);
  const dropped = traffic && traffic.first > 1 ? traffic.first - 1 : 0;

  return (
    <Tabs.Root value={tab} onValueChange={(value) => onTab(value === "raw" ? "raw" : "flow")} className="flex h-full min-h-0 flex-col">
      <Tabs.List aria-label="Traffic view" className={`${tabListClass} px-2`}>
        <Tabs.Trigger value="flow" className={tabClass}>
          Flow
        </Tabs.Trigger>
        <Tabs.Trigger value="raw" className={tabClass}>
          Raw
        </Tabs.Trigger>
      </Tabs.List>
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
        <label className="relative block w-44 shrink-0">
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
          <Tabs.Content value={tab} className="h-full min-h-0 focus-visible:-outline-offset-2">
            {shown.length === 0 ? (
              <p className="p-6 text-center text-sm text-on-surface-variant">
                {(rows?.length ?? 0) === 0 ? "No messages yet." : "No matching messages."}
              </p>
            ) : tab === "flow" ? (
              <FlowList key={`${type}/${text}`} rows={shown} noun={noun} people={people} request={request} selected={selected} onSelect={onSelect} answers={answers} />
            ) : (
              <TrafficList key={`${type}/${text}`} rows={shown} people={people} selected={selected} onSelect={onSelect} />
            )}
          </Tabs.Content>
        </Panel>
        {current ? (
          <>
            <Separator aria-label="Resize details" className={`${separatorClass} h-1`} />
            <Panel id="detail" defaultSize="45%" minSize={120}>
              <MessageDetail
                connectionId={connectionId}
                session={session}
                row={current}
                answer={answers.get(current.sequence)}
                onClose={() => onSelect(null)}
                {...(onSaveMessage ? { onSave: onSaveMessage } : {})}
              />
            </Panel>
          </>
        ) : null}
      </Group>
    </Tabs.Root>
  );
}
