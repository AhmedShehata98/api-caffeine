import type { StreamMark } from "../services/models";

/** Ring, filled circle or square: the shape differs as well as the colour. */
const marks: Record<StreamMark, { label: string; className: string }> = {
  idle: { label: "Not connected", className: "rounded-full border-2 border-current" },
  connecting: { label: "Connecting", className: "rounded-full border-2 border-status-3xx" },
  live: { label: "Live", className: "rounded-full bg-status-2xx" },
  reconnecting: { label: "Reconnecting", className: "rounded-full border-2 border-status-4xx" },
  failed: { label: "Failed", className: "rounded-[2px] bg-status-5xx" },
};

export function StatusMark({ state }: { state: StreamMark }) {
  return <span role="img" aria-label={marks[state].label} className={`size-2.5 shrink-0 ${marks[state].className}`} />;
}
