import { Check, Search } from "lucide-react";
import { Tabs } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { separatorClass } from "../../../../components/separator";
import { tabClass, tabListClass } from "../../../../components/tabs";
import { searchStream } from "../../../../lib/ipc/stream";
import { useStreamTraffic } from "../../store/traffic";
import { useStreamSessions } from "../../store/sessions";
import { useDeliveries } from "../../hooks/useDeliveries";
import { useChecks } from "../../hooks/useChecks";
import type { ConnectionCheck } from "../../services/checks";
import { acknowledgements, typeOf } from "../../services/flow";
import type { MessageFormat } from "../../services/models";
import { rowsAt } from "../../services/timeline";
import { ChecksPanel } from "./ChecksPanel";
import { FlowList } from "./FlowList";
import { MessageDetail } from "./MessageDetail";
import { TrafficList } from "./TrafficList";
import { pillClass } from "../styles";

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
  checks: ConnectionCheck[];
  /** Left out: there is no Checks tab. */
  onChecks?: ((change: (checks: ConnectionCheck[]) => ConnectionCheck[]) => void) | undefined;
  webSocket: boolean;
  /** WebRTC only: the channels' names, and the Path tab. */
  peer?: { channels: string[]; path: React.ReactNode } | undefined;
}

export type TrafficTab = "flow" | "raw" | "path" | "checks";

const chipClass =
  "state-layer inline-flex h-8 max-w-44 shrink-0 items-center gap-1 rounded-lg border border-input-border px-3 text-[13px] font-medium focus-visible:-outline-offset-2 aria-pressed:border-transparent aria-pressed:bg-secondary-container aria-pressed:text-on-secondary-container";

function Chip({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button type="button" title={label} className={chipClass} aria-pressed={pressed} onClick={onClick}>
      {pressed ? <Check size={14} aria-hidden className="shrink-0" /> : null}
      <span className="truncate">{label}</span>
    </button>
  );
}

/** The traffic as a flow between the two sides, or every message as it came. */
export function TrafficView({ connectionId, session, head, request, noun, people = [], onSaveMessage, tab, onTab, selected, onSelect, moment, checks, onChecks, webSocket, peer }: Props) {
  const entry = useStreamTraffic((s) => s.traffic[connectionId]);
  const traffic = entry?.session === session ? entry : undefined;
  const [type, setType] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ text: string; sequences: Set<number> } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  /** `Ctrl+F` was pressed and the field is not there yet. */
  const searchWanted = useRef(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        if (searchInput.current) searchInput.current.select();
        else {
          searchWanted.current = true;
          onTab("raw");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onTab]);
  // Only Raw has the field.
  useEffect(() => {
    if (tab !== "raw" || !searchWanted.current) return;
    searchWanted.current = false;
    searchInput.current?.focus();
  }, [tab]);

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

  const channels = peer?.channels.join("\n");
  // A channel is not a user: its rows are all this side's, and its name is their type.
  const all = useMemo(() => {
    if (channels === undefined) return traffic?.rows;
    const names = channels.split("\n");
    return traffic?.rows.map((row) => ({
      ...row,
      participant: 0,
      event: row.kind === "message" ? (names[row.participant] ?? row.event) : row.event,
    }));
  }, [traffic?.rows, channels]);
  const rows = useMemo(() => all && rowsAt(all, moment), [all, moment]);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows ?? []) {
      const name = typeOf(row);
      if (name !== null) map.set(name, (map.get(name) ?? 0) + 1);
    }
    return [...map];
  }, [rows]);
  /** Flow has no search field, so nothing is left out of it. */
  const query = tab === "raw" ? text : "";
  const shown = useMemo(
    () =>
      (rows ?? []).filter(
        (row) =>
          (type === null || typeOf(row) === type) &&
          (query === "" || (found?.text === query && found.sequences.has(row.sequence))),
      ),
    [rows, type, query, found],
  );
  const current = rows?.find((row) => row.sequence === selected);
  // From every row: a filter must not hide an event's answer.
  const answers = useMemo(() => acknowledgements(rows ?? []), [rows]);
  const dropped = traffic && traffic.first > 1 ? traffic.first - 1 : 0;
  const live = useStreamSessions((s) => s.sessions[connectionId]);
  const deliveries = useDeliveries(rows ?? [], live, people.length);
  const outcomes = useChecks(connectionId, session, checks, live, deliveries);
  const failed = checks.filter((c) => outcomes.get(c.id)?.state === "failed").length;
  const passed = checks.filter((c) => outcomes.get(c.id)?.state === "passed").length;

  return (
    <Tabs.Root value={tab} onValueChange={(value) => onTab(value === "raw" || value === "checks" || value === "path" ? value : "flow")} className="flex h-full min-h-0 flex-col">
      <Tabs.List aria-label="Traffic view" className={`${tabListClass} shrink-0 px-2`}>
        <Tabs.Trigger value="flow" className={`${tabClass} h-11 flex-1 justify-center`}>
          Flow
        </Tabs.Trigger>
        <Tabs.Trigger value="raw" className={`${tabClass} h-11 flex-1 justify-center`}>
          Raw
        </Tabs.Trigger>
        {peer ? (
          <Tabs.Trigger value="path" className={`${tabClass} h-11 flex-1 justify-center`}>
            Path
          </Tabs.Trigger>
        ) : null}
        {onChecks ? (
          <Tabs.Trigger value="checks" className={`${tabClass} h-11 flex-1 justify-center gap-1.5`}>
            Checks
            {checks.length > 0 ? (
              <span className={`text-xs tabular-nums ${failed > 0 ? "text-error" : "text-on-surface-variant"}`}>
                {failed > 0 ? `${failed} failed` : `${passed}/${checks.length}`}
              </span>
            ) : null}
          </Tabs.Trigger>
        ) : null}
      </Tabs.List>
      {tab === "path" && peer ? (
        <Tabs.Content value="path" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          {peer.path}
        </Tabs.Content>
      ) : tab === "checks" && onChecks ? (
        <Tabs.Content value="checks" className="min-h-0 flex-1 focus-visible:-outline-offset-2">
          <ChecksPanel checks={checks} outcomes={outcomes} webSocket={webSocket} onChange={onChecks} />
        </Tabs.Content>
      ) : (
      <>
      <div className="flex shrink-0 gap-1.5 overflow-x-auto px-3 pt-2.5 pb-1.5 [scrollbar-width:none]" role="group" aria-label="Filter by type">
        <Chip label={`All ${rows?.length ?? 0}`} pressed={type === null} onClick={() => setType(null)} />
        {counts.map(([name, count]) => (
          <Chip key={name} label={`${name} ${count}`} pressed={type === name} onClick={() => setType(type === name ? null : name)} />
        ))}
      </div>
      {tab === "raw" ? (
        <label className={`${pillClass} mx-3 mb-1.5 h-10 shrink-0 gap-2 px-3.5`}>
          <span className="sr-only">Search messages</span>
          <Search size={16} aria-hidden className="shrink-0 text-on-surface-variant" />
          <input
            ref={searchInput}
            value={text}
            placeholder="Search (Ctrl+F)"
            onChange={(e) => setText(e.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none! placeholder:text-on-surface-variant"
          />
        </label>
      ) : null}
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
              <FlowList key={type} rows={shown} noun={noun} {...(peer ? { remote: "Peer" } : {})} people={people} request={request} selected={selected} onSelect={onSelect} answers={answers} deliveries={deliveries} startedAt={live?.startedAt ?? 0} />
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
                {...(onChecks
                  ? {
                      onCheck: (rule) => {
                        onChecks((list) => [...list, { id: crypto.randomUUID(), rule }]);
                        onTab("checks");
                      },
                    }
                  : {})}
              />
            </Panel>
          </>
        ) : null}
      </Group>
      </>
      )}
    </Tabs.Root>
  );
}
