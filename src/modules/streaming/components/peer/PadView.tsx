import { Eraser, PenLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { outlinedButtonClass, textButtonClass } from "../../../../components/buttons";
import { errorTextClass } from "../../../../components/forms";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { sendMessage } from "../../services/connect";
import { drawing, lostPoints, padMessage, receivedPoints, type PadPoint } from "../../services/pad";

/** A pointer moves far more often than is worth sending. */
const sendGapMs = 30;
const autoPoints = 90;

function strokesOf(points: PadPoint[]): PadPoint[][] {
  const strokes = new Map<number, PadPoint[]>();
  for (const point of points) {
    const stroke = strokes.get(point.stroke);
    if (stroke) stroke.push(point);
    else strokes.set(point.stroke, [point]);
  }
  return [...strokes.values()];
}

interface PaperProps {
  label: string;
  points: PadPoint[];
  lost?: PadPoint[];
  onPointer?: (x: number, y: number, begins: boolean) => void;
}

function Paper({ label, points, lost = [], onPointer }: PaperProps) {
  const at = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)] as const;
  };
  return (
    <figure className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
      <figcaption className="text-sm font-semibold">{label}</figcaption>
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label}: ${points.length} points${lost.length > 0 ? `, ${lost.length} lost` : ""}`}
        className={`min-h-0 w-full flex-1 touch-none rounded-2xl bg-stream-well ${onPointer ? "cursor-crosshair" : ""}`}
        onPointerDown={
          onPointer &&
          ((event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            onPointer(...at(event), true);
          })
        }
        onPointerMove={
          onPointer &&
          ((event) => {
            if (event.buttons === 1) onPointer(...at(event), false);
          })
        }
      >
        {strokesOf(points).map((stroke) => (
          <polyline
            key={stroke[0]?.stroke}
            points={stroke.map((p) => `${p.x * 1000},${p.y * 1000}`).join(" ")}
            fill="none"
            stroke="var(--c-primary)"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {lost.map((p) => (
          // A line of no length, so the ring stays round on a stretched paper.
          <g key={p.n} fill="none" strokeLinecap="round" vectorEffect="non-scaling-stroke">
            <path d={`M${p.x * 1000} ${p.y * 1000}h0`} stroke="var(--h-status5xx)" strokeWidth={10} vectorEffect="non-scaling-stroke" />
            <path d={`M${p.x * 1000} ${p.y * 1000}h0`} stroke="var(--stream-well)" strokeWidth={5} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
    </figure>
  );
}

interface Props {
  connectionId: string;
  /** The channel the drawing goes over, and its name. */
  channel: number;
  name: string;
  reliable: boolean;
  /** Messages of that channel. */
  rows: StreamRow[];
  live: boolean;
}

/** Draws on this side and shows what arrives, so loss can be seen. */
export function PadView({ connectionId, channel, name, reliable, rows, live }: Props) {
  const [sent, setSent] = useState<PadPoint[]>([]);
  const [loss, setLoss] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [cleared, setCleared] = useState(0);
  const pen = useRef({ stroke: 0, n: 0, at: 0 });
  const auto = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopAuto = () => {
    if (auto.current !== null) clearInterval(auto.current);
    auto.current = null;
  };
  useEffect(() => stopAuto, []);

  const draw = (x: number, y: number, begins: boolean) => {
    if (!live) return;
    const now = Date.now();
    if (!begins && now - pen.current.at < sendGapMs) return;
    if (begins) pen.current.stroke += 1;
    pen.current.at = now;
    pen.current.n += 1;
    const point = { stroke: pen.current.stroke, n: pen.current.n, x, y };
    setSent((list) => [...list, point]);
    // Loss made here: the point is drawn and never sent.
    if (Math.random() * 100 < loss) return;
    void sendMessage(connectionId, channel, { type: "text", text: padMessage(point) }).then((result) =>
      setError(result.ok ? null : result.failure.message),
    );
  };

  const drawForMe = () => {
    stopAuto();
    const path = drawing(autoPoints);
    let index = 0;
    auto.current = setInterval(() => {
      const point = path[index];
      if (!point) stopAuto();
      else {
        pen.current.at = 0;
        draw(point.x, point.y, index === 0);
        index += 1;
      }
    }, sendGapMs + 5);
  };

  const received = receivedPoints(rows).filter((point) => point.n > cleared);
  const lost = lostPoints(sent, received);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 pb-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <button type="button" className={outlinedButtonClass} disabled={!live} onClick={drawForMe}>
          <PenLine size={16} aria-hidden /> Draw for me
        </button>
        <label className="flex items-center gap-2 text-sm whitespace-nowrap">
          Simulated loss
          <input
            type="range"
            min={0}
            max={60}
            step={5}
            value={loss}
            onChange={(event) => setLoss(Number(event.target.value))}
            className="w-32 accent-primary"
          />
          <span className="w-9 tabular-nums">{loss}%</span>
        </label>
        <button
          type="button"
          className={`${textButtonClass} ml-auto`}
          onClick={() => {
            stopAuto();
            setSent([]);
            setCleared(pen.current.n);
          }}
        >
          <Eraser size={16} aria-hidden /> Clear
        </button>
      </div>
      <div className="flex min-h-0 flex-1 gap-2">
        <Paper label="You draw" points={sent} onPointer={draw} />
        <Paper label="What arrived" points={received} lost={lost} />
      </div>
      {error ? (
        <p role="alert" className={`text-xs ${errorTextClass}`}>
          {error}
        </p>
      ) : null}
      <p role="status" className="text-xs text-on-surface-variant tabular-nums">
        Over “{name}”{reliable ? ", a reliable channel: nothing is lost on the way" : ""} · {sent.length} sent ·{" "}
        {received.length} arrived · {lost.length} lost
      </p>
    </div>
  );
}
