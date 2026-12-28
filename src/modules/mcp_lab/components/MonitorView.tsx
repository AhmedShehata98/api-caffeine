import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Copy, Download, Eraser, Pin, PinOff, Terminal, TriangleAlert } from "lucide-react";
import { useRef, useState } from "react";

import {
  mcpMonitorClear,
  mcpMonitorExport,
  mcpMonitorSnapshot,
  type McpMonitorFilter,
  type McpMonitorKind,
  type McpMonitorRow,
  type RpcDirection,
  type RpcFrameKind,
} from "../../../lib/ipc/mcp";
import { unwrap } from "../../../lib/query";
import { textButtonClass } from "../../../components/dialog/Dialog";
import { fieldClass, selectClass } from "../../../components/forms";
import { showFailure } from "../../../components/toast/toast";
import { IconButton } from "../../../components/IconButton";
import { listRowSelectedClass } from "../../../components/list";
import { CircularProgress } from "../../../components/Progress";
import type { Connection } from "../store/connections";
import { localIso } from "../services/monitorFormat";
import { useMonitorTicks } from "../store/monitorTicks";
import { MonitorDetail } from "./MonitorDetail";

interface Props {
  serverId: string;
  connection: Connection;
  kind: McpMonitorKind;
  pinned: boolean;
  onPinChanged: (pinned: boolean) => void;
}

const titles: Record<McpMonitorKind, string> = { protocol: "Protocol", network: "Network", console: "Console" };
const directions: RpcDirection[] = ["incoming", "outgoing"];
const frameKinds: RpcFrameKind[] = ["request", "response", "notification", "warning"];
const rowHeight = 60;
/** More rows than any pane shows at once. */
const windowRows = 60;
const copiedMessage = "Sanitized JSON export copied to clipboard.";

function subtitle(row: McpMonitorRow): string {
  return [
    `#${row.sequence}`,
    row.timestamp === null ? null : localIso(row.timestamp),
    row.frameKind,
    row.network === null ? null : `${row.network.status ?? "No status"} · ${row.network.durationMs} ms`,
    row.durationMs === null ? null : `${row.durationMs} ms`,
    row.pairedSequence === null ? null : `paired #${row.pairedSequence}`,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

function Rows({
  rows,
  kind,
  selected,
  onSelect,
}: {
  rows: McpMonitorRow[];
  kind: McpMonitorKind;
  selected: number | null;
  onSelect: (sequence: number) => void;
}) {
  const [top, setTop] = useState(0);
  const first = Math.max(0, Math.floor(top / rowHeight) - 5);
  const shown = rows.slice(first, first + windowRows);
  const Icon = kind === "console" ? Terminal : ArrowLeftRight;
  return (
    <div
      className="h-full overflow-y-auto rounded-card border border-outline-variant"
      onScroll={(event) => setTop(event.currentTarget.scrollTop)}
    >
      <ul role="list" className="relative" style={{ height: rows.length * rowHeight }}>
        {shown.map((row, offset) => (
          <li key={row.sequence} className="absolute inset-x-0" style={{ top: (first + offset) * rowHeight }}>
            <button
              type="button"
              aria-pressed={selected === row.sequence}
              className={`group state-layer flex w-full items-center gap-3 px-3 text-left focus-visible:-outline-offset-2 ${
                selected === row.sequence ? listRowSelectedClass : ""
              }`}
              style={{ height: rowHeight }}
              onClick={() => onSelect(row.sequence)}
            >
              {row.frameKind === "warning" ? (
                <TriangleAlert
                  size={20}
                  aria-hidden
                  className="shrink-0 text-status-4xx group-aria-pressed:text-inherit"
                />
              ) : (
                <Icon size={20} aria-hidden className="shrink-0" />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{row.title}</span>
                <span className="block truncate text-xs text-on-surface-variant group-aria-pressed:text-inherit">
                  {subtitle(row)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One of the three monitors: a filterable list, its detail, clear, pin and export. Port of `McpMonitorView`. */
export function MonitorView({ serverId, connection, kind, pinned, onPinChanged }: Props) {
  const [text, setText] = useState("");
  const [direction, setDirection] = useState<RpcDirection | null>(null);
  const [frameKind, setFrameKind] = useState<RpcFrameKind | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<{ text: string; copied: boolean } | { failure: string } | null>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const tick = useMonitorTicks((s) => s.ticks[serverId] ?? 0);

  const filter: McpMonitorFilter = { text, direction, frameKind };
  const snapshot = useQuery({
    queryKey: ["mcp-monitor", serverId, connection.token, kind, filter, tick],
    queryFn: () => unwrap(mcpMonitorSnapshot(serverId, kind, filter)),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const rows = snapshot.data?.rows ?? [];
  const total = snapshot.data?.total ?? 0;
  const dropped = snapshot.data?.dropped ?? 0;
  const selectedRow = rows.find((row) => row.sequence === selected) ?? null;

  const clear = async () => {
    const result = await mcpMonitorClear(serverId, kind);
    if (!result.ok) return showFailure(result.failure);
    setSelected(null);
  };

  const exportCaptures = async (copy: boolean) => {
    setExporting(true);
    setExported(null);
    const result = await mcpMonitorExport(serverId, kind, filter);
    setExporting(false);
    if (!result.ok) return setExported({ failure: result.failure.message });
    if (!copy) return setExported({ text: result.value, copied: false });
    try {
      await navigator.clipboard.writeText(result.value);
      setExported({ text: result.value, copied: true });
    } catch {
      setExported({ text: result.value, copied: false });
    }
  };

  const list =
    rows.length === 0 ? (
      <p className="p-3 text-sm text-on-surface-variant">
        {total === 0 ? "No captures yet. Run an operation to see diagnostics." : "No captures match this filter."}
      </p>
    ) : (
      <Rows key={kind} rows={rows} kind={kind} selected={selected} onSelect={setSelected} />
    );
  const detail =
    selectedRow === null ? (
      <p className="p-3 text-sm text-on-surface-variant">Select a capture to inspect it.</p>
    ) : (
      <MonitorDetail
        key={`${kind}-${selectedRow.sequence}`}
        serverId={serverId}
        kind={kind}
        sequence={selectedRow.sequence}
        pairing={selectedRow.pairedSequence}
        onPair={setSelected}
      />
    );
  return (
    <div
      className="flex h-full min-h-0 flex-col gap-3 p-6"
      onKeyDown={(event) => {
        if (event.ctrlKey && event.key.toLowerCase() === "f") {
          event.preventDefault();
          filterInput.current?.focus();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-4">
        <h3 className="font-headline text-title-l">{titles[kind]}</h3>
        <span className="truncate text-sm">
          {rows.length} / {total} captures
        </span>
        {connection.era === undefined ? null : (
          <span className="truncate rounded-tag bg-surface-highest px-2 py-1 text-xs">{connection.era} era</span>
        )}
        <button type="button" className={textButtonClass} onClick={() => void clear()}>
          <Eraser size={16} aria-hidden /> Clear captures
        </button>
        <IconButton
          icon={pinned ? Pin : PinOff}
          label={pinned ? "Unpin monitor" : "Pin monitor"}
          onClick={() => onPinChanged(!pinned)}
        />
        <IconButton
          icon={Copy}
          label="Copy filtered sanitized JSON export"
          disabled={rows.length === 0 || exporting}
          onClick={() => void exportCaptures(true)}
        />
        <IconButton
          icon={Download}
          label="Export filtered sanitized captures"
          disabled={rows.length === 0 || exporting}
          onClick={() => void exportCaptures(false)}
        />
        {exporting ? <CircularProgress label="Exporting captures" size={20} /> : null}
      </div>
      {snapshot.isError ? (
        <p role="alert" className="text-sm text-error">
          Could not observe diagnostic updates.
        </p>
      ) : null}
      {exported !== null && "failure" in exported ? (
        <p role="alert" className="text-sm text-error">
          {exported.failure}
        </p>
      ) : null}
      {exported !== null && "text" in exported ? (
        <div className="space-y-1">
          <p role="status" className="text-sm">
            {exported.copied ? copiedMessage : "Sanitized JSON export ready to copy."}
          </p>
          {exported.copied ? null : (
            <pre className="line-clamp-4 max-h-24 overflow-hidden whitespace-pre-wrap break-all text-xs select-text">
              {exported.text}
            </pre>
          )}
          <button type="button" className={textButtonClass} onClick={() => setExported(null)}>
            Clear export
          </button>
        </div>
      ) : null}
      {dropped > 0 ? <p className="truncate text-sm">{dropped} older entries dropped</p> : null}
      <label className="block">
        <span className="mb-1 block text-xs text-on-surface-variant">Filter captures</span>
        <input
          ref={filterInput}
          className={fieldClass}
          value={text}
          maxLength={256}
          placeholder="Method, id, URL or console line · Ctrl+F"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      {kind === "protocol" ? (
        <div className="flex flex-wrap gap-4">
          <select
            className={selectClass}
            aria-label="Direction"
            value={direction ?? ""}
            onChange={(event) => setDirection((event.target.value || null) as RpcDirection | null)}
          >
            <option value="">All directions</option>
            {directions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            aria-label="Frame kind"
            value={frameKind ?? ""}
            onChange={(event) => setFrameKind((event.target.value || null) as RpcFrameKind | null)}
          >
            <option value="">All frame kinds</option>
            {frameKinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="@container min-h-0 flex-1">
        <div className="flex h-full flex-col gap-3 @[1000px]:flex-row">
          <div className="h-[35%] min-h-0 @[1000px]:h-full @[1000px]:flex-1">{list}</div>
          <div className="min-h-0 flex-1 border-t border-outline-variant pt-3 @[1000px]:border-t-0 @[1000px]:border-l @[1000px]:pt-0 @[1000px]:pl-3">
            {detail}
          </div>
        </div>
      </div>
    </div>
  );
}
