import { useRef } from "react";

import type { StreamRow } from "../../../../lib/ipc/stream";
import { moveMoment, ripplePath, toWave, windowMs } from "../../services/timeline";

const width = 600;
const height = 48;
const middle = height / 2;
/** One wave of the line that travels while connecting: 2π × 9 units, as the keyframes move it. */
const travelling = Array.from({ length: 241 }, (_, i) => {
  const x = i * 3 - 60;
  return `${i === 0 ? "M" : "L"}${x} ${(middle + 5 * Math.sin(x / 9)).toFixed(1)}`;
}).join("");

interface Props {
  rows: StreamRow[];
  /** The newest moment of the session, in ms since it began. */
  end: number;
  /** The moment looked at; `null` is now. */
  moment: number | null;
  onMoment: (moment: number | null) => void;
  /** No reply yet: a wave travels along the line. */
  connecting: boolean;
  live: boolean;
}

/** The rhythm of the last thirty seconds, and the control for going back in it. */
export function Wave({ rows, end, moment, onMoment, connecting, live }: Props) {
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
      className="relative h-12 min-w-0 flex-1 cursor-ew-resize touch-none overflow-hidden rounded-2xl bg-stream-well -outline-offset-3"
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
      <svg aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="block size-full">
        {connecting ? (
          <path
            d={travelling}
            fill="none"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            className="stroke-outline motion-safe:animate-stream-travel"
          />
        ) : (
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={`M${x(wave.before)} ${middle}H${width}`} vectorEffect="non-scaling-stroke" className="stroke-outline-variant" />
            {wave.before > 0 ? (
              // Dots: before the session began.
              <path
                d={`M0 ${middle}H${x(wave.before)}`}
                strokeWidth={2}
                strokeDasharray="1 6"
                vectorEffect="non-scaling-stroke"
                className="stroke-outline"
              />
            ) : null}
            {(["received", "sent"] as const).map((kind) => (
              <path
                key={kind}
                d={ripplePath(wave.marks, kind, width, height)}
                strokeWidth={2.4}
                vectorEffect="non-scaling-stroke"
                className={kind === "sent" ? "stroke-primary" : "stroke-status-3xx"}
              />
            ))}
            {wave.marks.map((mark) =>
              mark.kind === "drop" ? (
                <path
                  key={`drop-${mark.at}`}
                  d={`M${x(mark.at) - 4} ${middle - 4}l8 8m0-8l-8 8`}
                  strokeWidth={2.5}
                  vectorEffect="non-scaling-stroke"
                  className="stroke-status-5xx"
                />
              ) : null,
            )}
          </g>
        )}
      </svg>
      {/* Drawn outside the picture, which is stretched to the width. */}
      {connecting ? null : cursor === null ? (
        <span aria-hidden className={`absolute top-1/2 right-1 size-2 -translate-y-1/2 rounded-full ${live ? "bg-status-2xx" : "bg-outline"}`} />
      ) : (
        <span aria-hidden className="absolute inset-y-1 w-0.5 -translate-x-1/2 bg-on-surface" style={{ left: `${(cursor / width) * 100}%` }} />
      )}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-1 h-3 text-[11px] leading-3 font-medium text-on-surface-variant">
        {wave.silences.map((silence) => (
          <span key={silence.at} className="absolute -translate-x-1/2 whitespace-nowrap" // Held inside the box, also near its ends.
            style={{ left: `clamp(2rem, ${silence.at * 100}%, 100% - 2rem)` }}>
            {(silence.ms / 1000).toFixed(0)} s quiet
          </span>
        ))}
      </span>
    </div>
  );
}
