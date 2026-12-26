import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { useState } from "react";

import {
  mcpMonitorCopy,
  mcpMonitorEntry,
  mcpMonitorLoadFull,
  type McpMonitorBody,
  type McpMonitorKind,
  type McpNetworkBodySide,
} from "../../../lib/ipc/mcp";
import { unwrap } from "../../../lib/query";
import { CodeView } from "../../../components/CodeView";
import { textButtonClass } from "../../../components/dialog/Dialog";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { LinearProgress } from "../../../components/Progress";
import { headerDisplay } from "../services/monitorFormat";
import { headerLimit } from "../constants/limits";

type Pane = "requestBody" | "responseBody" | "request" | "response";

interface Props {
  serverId: string;
  kind: McpMonitorKind;
  sequence: number;
  /** Changes when the capture got paired, so the entry is read again. */
  pairing: number | null;
  onPair: (sequence: number) => void;
}

function Headers({ headers }: { headers: Record<string, string[]> }) {
  const names = Object.keys(headers);
  if (names.length === 0) return <p className="p-3 text-sm">No headers captured.</p>;
  return (
    <ul aria-label="Headers" tabIndex={0} className="h-full overflow-y-auto focus-visible:-outline-offset-2">
      {names.map((name) => {
        const value = (headers[name] ?? []).map(headerDisplay).join("\n");
        return (
          <li key={name} className="space-y-1 py-2">
            <div
              className={`truncate text-sm font-semibold ${name.toLowerCase().startsWith("mcp-") ? "text-primary" : ""}`}
            >
              {name}
            </div>
            <div className="whitespace-pre-wrap break-all text-sm select-text">
              {value.length > headerLimit ? `${value.slice(0, headerLimit)}…` : value}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const sideOf = (pane: Pane): McpNetworkBodySide => (pane === "requestBody" ? "request" : "response");

/** One capture: its preview, a copy of the whole text, and the paired frame. Port of `McpMonitorDetail`. */
export function MonitorDetail({ serverId, kind, sequence, pairing, onPair }: Props) {
  const entryQuery = useQuery({
    queryKey: ["mcp-monitor-entry", serverId, kind, sequence, pairing],
    queryFn: () => unwrap(mcpMonitorEntry(serverId, kind, sequence)),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const [pane, setPane] = useState<Pane>("responseBody");
  const [loading, setLoading] = useState<Set<McpNetworkBodySide>>(new Set());
  const [loaded, setLoaded] = useState<Partial<Record<McpNetworkBodySide, string>>>({});
  const [messages, setMessages] = useState<Partial<Record<McpNetworkBodySide, string>>>({});

  const entry = entryQuery.data;
  if (entry === undefined || entry === null) {
    return (
      <p className="p-3 text-sm">
        {entryQuery.isError ? "This diagnostic session is no longer active." : "This capture is no longer retained."}
      </p>
    );
  }
  const network = entry.network;
  const showBody = pane === "requestBody" || pane === "responseBody";
  const side = sideOf(pane);
  const body: McpMonitorBody =
    side === "request" && entry.requestBody !== null
      ? entry.requestBody
      : { text: entry.text, size: entry.size, truncated: entry.truncated, fullAvailable: entry.fullAvailable };
  const bodyName = side === "request" ? "request" : "response";
  const full = loaded[side] !== undefined;
  const busy = loading.has(side);
  const message = messages[side];
  const note = (text: string) => setMessages((m) => ({ ...m, [side]: text }));

  const copy = async () => {
    const result = await mcpMonitorCopy(serverId, kind, sequence, side);
    if (!result.ok) return note(result.failure.message);
    try {
      await navigator.clipboard.writeText(result.value);
      note("Copied sanitized capture.");
    } catch {
      note("Could not copy this capture.");
    }
  };

  const loadFull = async () => {
    setLoading((s) => new Set(s).add(side));
    setMessages((m) => ({ ...m, [side]: undefined }));
    const result = await mcpMonitorLoadFull(serverId, kind, sequence, side);
    setLoading((s) => {
      const next = new Set(s);
      next.delete(side);
      return next;
    });
    if (result.ok) setLoaded((l) => ({ ...l, [side]: result.value }));
    else setMessages((m) => ({ ...m, [side]: result.failure.message }));
  };

  const duration = entry.durationMs ?? network?.durationMs ?? null;
  const copyLabel =
    network === null
      ? body.fullAvailable
        ? "Copy capture"
        : "Copy retained body"
      : body.fullAvailable
        ? `Copy ${bodyName} body`
        : `Copy retained ${bodyName} body`;
  const text = loaded[side] ?? body.text;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <h4 className="truncate text-title-m">Capture #{entry.sequence}</h4>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Sanitized capture</span>
        {showBody ? <span>{body.size} bytes</span> : null}
        {entry.frame?.redacted ? (
          <span className="rounded-tag bg-surface-highest px-2 py-1 text-xs">Redacted</span>
        ) : null}
        {duration !== null ? <span>{duration} ms</span> : null}
        {showBody ? (
          <button type="button" className={textButtonClass} onClick={() => void copy()}>
            <Copy size={16} aria-hidden /> {copyLabel}
          </button>
        ) : null}
        {showBody && body.truncated && body.fullAvailable && !full ? (
          <button type="button" className={textButtonClass} disabled={busy} onClick={() => void loadFull()}>
            Load full
          </button>
        ) : null}
        {entry.pairedSequence !== null ? (
          <button type="button" className={textButtonClass} onClick={() => onPair(entry.pairedSequence ?? 0)}>
            View paired frame #{entry.pairedSequence}
          </button>
        ) : null}
      </div>
      {showBody && body.truncated ? (
        <p className="text-sm">
          {body.fullAvailable
            ? full
              ? "Full retained capture loaded."
              : `Truncated preview · ${body.size} bytes retained`
            : "Partial transport body · the complete body was not retained."}
        </p>
      ) : null}
      {showBody && message !== undefined ? (
        <p role="status" className="text-sm">
          {message}
        </p>
      ) : null}
      {showBody && busy ? <LinearProgress label="Loading the full capture" /> : null}
      {network !== null ? (
        <>
          <p className="truncate text-sm">
            {network.method} · {network.status ?? "No status"} · {network.url}
          </p>
          <div className="overflow-x-auto">
            <SegmentedControl
              label="Network capture"
              value={pane}
              options={[
                { value: "requestBody", label: "Request body" },
                { value: "responseBody", label: "Response body" },
                { value: "request", label: "Request headers" },
                { value: "response", label: "Response headers" },
              ]}
              onChange={setPane}
            />
          </div>
        </>
      ) : null}
      <div className="min-h-0 flex-1">
        {network !== null && !showBody ? (
          <Headers headers={pane === "request" ? network.requestHeaders : network.responseHeaders} />
        ) : network !== null && body.size === 0 ? (
          <p className="p-3 text-sm">No {bodyName} body captured.</p>
        ) : (
          <CodeView
            value={text}
            readOnly
            language={kind === "console" ? null : "json"}
            label={`Capture ${entry.sequence}`}
          />
        )}
      </div>
    </div>
  );
}
