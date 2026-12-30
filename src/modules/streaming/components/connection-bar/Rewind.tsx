import { useEffect } from "react";

import type { StreamRow } from "../../../../lib/ipc/stream";
import { useSessionClock } from "../../hooks/useSessionClock";
import { Wave } from "./Wave";

interface Props {
  rows: StreamRow[];
  startedAt: number;
  lastAt: number;
  running: boolean;
  connecting: boolean;
  live: boolean;
  moment: number | null;
  onMoment: (moment: number | null) => void;
}

/** The wave on the session's clock. `Esc` returns to now from anywhere. */
export function Rewind({ rows, startedAt, lastAt, running, connecting, live, moment, onMoment }: Props) {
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
    <Wave
      rows={rows}
      end={Math.max(end, rows.at(-1)?.atMs ?? 0)}
      moment={moment}
      onMoment={onMoment}
      connecting={connecting}
      live={live}
    />
  );
}
