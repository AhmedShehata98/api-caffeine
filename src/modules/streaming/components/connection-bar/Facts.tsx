import { ArrowDown, ArrowUp } from "lucide-react";

/** What was sent and received, beside the wave. */
export function Facts({ sent, received }: { sent: number; received: number }) {
  return (
    <div className="shrink-0">
      <span className="sr-only">
        {received} received · {sent} sent
      </span>
      <div aria-hidden className="flex min-w-14 flex-col gap-0.5 text-[13px] leading-4.5 font-bold tabular-nums">
        <span className="flex items-center gap-1" title="Sent">
          <ArrowUp size={14} className="text-primary-strong" /> {sent}
        </span>
        <span className="flex items-center gap-1" title="Received">
          <ArrowDown size={14} className="text-status-3xx" /> {received}
        </span>
      </div>
    </div>
  );
}
