import type { ReactNode } from "react";

import { shapePath, type ShapeName } from "../services/shapes";
import { personColour } from "./Avatar";

export type ArtKind = "answer" | "orders" | "prices" | "chat" | "iochat";

const practiceDrawings: Record<string, ArtKind> = {
  ai: "answer",
  notifications: "orders",
  values: "prices",
  chat: "chat",
  prices: "prices",
};

/** The drawing of a practice example. */
export const practiceArt = (id: string): ArtKind => practiceDrawings[id] ?? "answer";

const line = "var(--c-outline-variant)";
const tint = (index: number) => `color-mix(in srgb, ${personColour(index)} 55%, var(--stream-pane))`;

const blob = (name: ShapeName, x: number, y: number, radius: number, fill: string) => (
  <path d={shapePath(name, x, y, radius)} fill={fill} />
);

const bar = (x: number, y: number, width: number, fill: string) => (
  <rect x={x} y={y} width={width} height={8} rx={4} fill={fill} />
);

const wave = "M20 96C48 96 50 52 76 56s26 34 52 26 26-52 52-48 20 18 40 12";

const drawings: Record<ArtKind, () => ReactNode> = {
  answer: () => (
    <>
      {blob("sun", 44, 42, 22, "var(--c-secondary-container)")}
      <path d="m44 30 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z" fill="var(--c-on-secondary-container)" />
      {bar(80, 26, 120, line)}
      {bar(80, 44, 96, line)}
      {bar(80, 62, 132, line)}
      {bar(80, 80, 58, line)}
      <rect x={146} y={76} width={8} height={16} rx={3} fill="var(--c-primary)" />
    </>
  ),
  orders: () =>
    (["cookie", "clover", "flower"] as const).map((shape, i) => (
      <g key={shape}>
        <rect x={34 + i * 8} y={14 + i * 34} width={172 - i * 16} height={28} rx={14} fill="var(--stream-raise)" opacity={1 - i * 0.22} />
        {blob(shape, 52 + i * 8, 28 + i * 34, 9, `var(--h-${["get", "put", "post"][i] ?? "other"})`)}
        {bar(70 + i * 8, 24 + i * 34, 86 - i * 14, line)}
      </g>
    )),
  prices: () => (
    <>
      <path d={`${wave}V112H20Z`} fill={personColour(2)} opacity={0.3} />
      <path d={wave} fill="none" stroke={personColour(2)} strokeWidth={4} strokeLinecap="round" />
      {blob("cookie", 180, 34, 10, personColour(2))}
    </>
  ),
  chat: () => (
    <>
      {blob("cookie", 46, 38, 20, tint(0))}
      {blob("clover", 194, 92, 20, tint(1))}
      <rect x={76} y={20} width={104} height={36} rx={18} fill={tint(0)} opacity={0.55} />
      {bar(92, 34, 64, "var(--c-on-surface)")}
      <rect x={68} y={74} width={98} height={36} rx={18} fill={tint(1)} opacity={0.55} />
      {bar(84, 88, 52, "var(--c-on-surface)")}
    </>
  ),
  iochat: () => (
    <>
      {blob("cookie", 40, 65, 22, tint(0))}
      {blob("sun", 120, 65, 24, "var(--c-secondary-container)")}
      {blob("clover", 200, 65, 22, tint(1))}
      <g fill="none" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
        <path stroke={personColour(0)} d="M66 56h24m-6-6 6 6-6 6M148 56h24m-6-6 6 6-6 6" />
        <path stroke="var(--h-status2xx)" d="M90 76H66m6-6-6 6 6 6" />
        <path stroke="var(--c-on-secondary-container)" d="m111 65 6 6 12-13" />
      </g>
    </>
  ),
};

/** A small drawing of what something does. Decoration only. */
export function Art({ kind, className = "" }: { kind: ArtKind; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 240 130" className={`w-full ${className}`}>
      {drawings[kind]()}
    </svg>
  );
}
