import { useRef } from "react";

import type { StreamRow } from "../../../../lib/ipc/stream";
import { moveMoment, toWave, windowMs } from "../../services/timeline";

const width = 300;
const height = 28;
const middle = height / 2;

interface Props {
  rows: StreamRow[];
  /** The newest moment of the session, in ms since it began. */
  end: number;
  /** The moment looked at; `null` is now. */
  moment: number | null;
  onMoment: (moment: number | null) => void;
}

/** The rhythm of the last thirty seconds, and the control for going back in it. */
export function Wave({ rows, end, moment, onMoment }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const shownEnd = Math.max(end, 1);
  // The picture stays on the newest thirty seconds until the moment leaves them.
  const right = moment !== null && moment < shownEnd - windowMs ? moment + windowMs / 2 : shownEnd;
  const wave = toWave(rows, right);
  const x = (at: number) => at * width;
  const cursor = moment === null ? null : x(Math.min(1, Math.max(0, (moment - (right - windowMs)) / windowMs)));
  const ago = moment === null ? 0 : Math.round((shownEnd - moment) / 1000);

  const seek = (clientX: number) => {
    const bounds = box.current?.getBoundingClientRect();
    if (!bounds || bounds.width === 0) return;
    const at = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
    const next = Math.max(0, right - windowMs + at * windowMs);
    onMoment(next >= shownEnd - 250 ? null : next);
  };

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={0}
      aria-label="Moment shown"
      aria-valuemin={0}
      aria-valuemax={Math.round(shownEnd / 1000)}
      aria-valuenow={Math.round((moment ?? shownEnd) / 1000)}
      aria-valuetext={moment === null ? "Now" : `${ago} s ago`}
      className="min-w-0 flex-1 cursor-ew-resize touch-none"
      onKeyDown={(event) => {
        const steps: Record<string, number> = { ArrowLeft: -1_000, ArrowRight: 1_000, PageUp: -5_000, PageDown: 5_000 };
        const step = steps[event.key];
        if (step !== undefined) onMoment(moveMoment(moment, step, shownEnd));
        else if (event.key === "End" || event.key === "Escape") onMoment(null);
        else if (event.key === "Home") onMoment(0);
        else return;
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        seek(event.clientX);
      }}
      onPointerMove={(event) => {
        if (event.buttons === 1) seek(event.clientX);
      }}
    >
      <svg aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block h-7 w-full">
        <line x1={x(wave.before)} x2={width} y1={middle} y2={middle} className="stroke-outline-variant" />
        {wave.before > 0 ? (
          // Dots: before the session began.
          <line x1={0} x2={x(wave.before)} y1={middle} y2={middle} strokeDasharray="1 5" className="stroke-outline" />
        ) : null}
        {wave.marks.map((mark) =>
          mark.kind === "drop" ? (
            <path
              key={`drop-${mark.at}`}
              d={`M${x(mark.at) - 3} ${middle - 5}l6 10m0-10l-6 10`}
              strokeWidth={2}
              className="stroke-status-5xx"
            />
          ) : (
            <line
              key={`${mark.kind}-${mark.at}`}
              x1={x(mark.at)}
              x2={x(mark.at)}
              y1={middle - mark.size * middle}
              y2={middle + mark.size * middle}
              strokeWidth={1.5}
              className={mark.kind === "sent" ? "stroke-primary" : "stroke-status-3xx"}
            />
          ),
        )}
        {cursor === null ? null : <line x1={cursor} x2={cursor} y1={0} y2={height} strokeWidth={2} className="stroke-on-surface" />}
      </svg>
      <span aria-hidden className="relative block h-3 text-[10px] leading-3 text-on-surface-variant">
        {wave.silences.map((silence) => (
          <span key={silence.at} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${silence.at * 100}%` }}>
            {(silence.ms / 1000).toFixed(0)} s
          </span>
        ))}
      </span>
    </div>
  );
}
