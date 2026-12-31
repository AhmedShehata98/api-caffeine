import { Check, Circle, X } from "lucide-react";

import { CircularProgress } from "../../../../components/Progress";
import type { StreamPeer, StreamStep } from "../../../../lib/ipc/stream";
import { segmentedListClass } from "../styles";

const titles = ["Signaling", "Network path", "Encryption", "Channels"] as const;

const results: Record<StreamStep["state"], string> = {
  pending: "Not started",
  active: "Working",
  done: "Done",
  failed: "Failed",
};

function Mark({ state }: { state: StreamStep["state"] }) {
  if (state === "active") return <CircularProgress label="Working" size={20} />;
  const Icon = state === "done" ? Check : state === "failed" ? X : Circle;
  const tone = state === "done" ? "text-status-2xx" : state === "failed" ? "text-status-5xx" : "text-on-surface-variant";
  return <Icon size={20} aria-hidden className={`shrink-0 ${tone}`} />;
}

/** The four steps of the way to the peer, each with its result and time. */
export function PeerSteps({ peer }: { peer: StreamPeer | null }) {
  return (
    <ol aria-label="Way to the peer" className={`${segmentedListClass} w-full text-left`}>
      {titles.map((title, index) => {
        const step = peer?.steps[index] ?? { state: index === 0 ? "active" : "pending", ms: null, note: "" };
        return (
          <li key={title}>
            <div className="flex min-h-14 items-center gap-3.5 px-4 py-2">
              <Mark state={step.state} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-semibold">{title}</span>
                {step.note === "" ? null : <span className="text-xs break-words text-on-surface-variant">{step.note}</span>}
              </span>
              <span className="shrink-0 text-xs text-on-surface-variant tabular-nums">
                {step.ms === null ? results[step.state] : `${results[step.state]} · ${step.ms} ms`}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
