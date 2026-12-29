import { useEffect } from "react";

import { smallTextButtonClass } from "../../../../components/buttons";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { useSessionClock } from "../../hooks/useSessionClock";
import { Wave } from "./Wave";

interface Props {
  rows: StreamRow[];
  startedAt: number;
  lastAt: number;
  running: boolean;
  moment: number | null;
  onMoment: (moment: number | null) => void;
}

/** The wave, and while looking back, a notice that says so. */
export function Rewind({ rows, startedAt, lastAt, running, moment, onMoment }: Props) {
  const end = useSessionClock(startedAt, lastAt, running);
  const rewound = moment !== null;

  useEffect(() => {
    if (!rewound) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onMoment(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rewound, onMoment]);

  return (
    <div className="flex flex-col">
      <Wave rows={rows} end={Math.max(end, rows.at(-1)?.atMs ?? 0)} moment={moment} onMoment={onMoment} />
      {rewound ? (
        <p className="flex items-center gap-2 text-xs">
          <span className="min-w-0 truncate">
            You see the stream as it was at {new Date(startedAt + moment).toLocaleTimeString()}. It stays connected.
          </span>
          <button type="button" className={`${smallTextButtonClass} shrink-0`} onClick={() => onMoment(null)}>
            Back to live
          </button>
        </p>
      ) : null}
    </div>
  );
}
