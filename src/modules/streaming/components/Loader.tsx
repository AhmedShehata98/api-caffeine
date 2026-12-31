import type { CSSProperties } from "react";

import { shapePolygon } from "../services/shapes";

/** The keyframes read the shapes from these. */
const shapes: CSSProperties & Record<`--sh-${string}`, string> = {
  "--sh-cookie": shapePolygon("cookie"),
  "--sh-tri": shapePolygon("tri"),
  "--sh-clover": shapePolygon("clover"),
  "--sh-sun": shapePolygon("sun"),
  "--sh-flower": shapePolygon("flower"),
};

/** M3's loading indicator: a shape that turns into others. */
export function Loader({ label, size = 48 }: { label: string; size?: number }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      className="inline-block shrink-0 bg-primary motion-safe:animate-stream-morph"
      style={{ ...shapes, width: size, height: size, clipPath: shapePolygon("cookie") }}
    />
  );
}
