import { Activity, Check, Plug, Signpost, TriangleAlert, Unplug } from "lucide-react";

import type { StreamRowKind } from "../../../../lib/ipc/stream";

/** The mark of a row about the connection itself, not a message. */
export function NoteIcon({ kind }: { kind: StreamRowKind }) {
  if (kind === "ping" || kind === "pong") {
    return <Activity size={14} aria-hidden className="shrink-0 text-on-surface-variant" />;
  }
  if (kind === "signal") return <Signpost size={14} aria-hidden className="shrink-0 text-status-3xx" />;
  if (kind === "ack") return <Check size={14} aria-hidden className="shrink-0 text-status-2xx" />;
  if (kind === "noAck") return <TriangleAlert size={14} aria-hidden className="shrink-0 text-status-4xx" />;
  const Icon = kind === "open" ? Plug : Unplug;
  return <Icon size={14} aria-hidden className={`shrink-0 ${kind === "open" ? "text-status-2xx" : "text-status-4xx"}`} />;
}
