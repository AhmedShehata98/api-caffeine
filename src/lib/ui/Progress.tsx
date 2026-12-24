import type { ComponentProps } from "react";

/** Work of unknown length. The label is read out, so say what is loading. */
export function CircularProgress({ label, size = 32 }: { label: string; size?: number }) {
  return (
    <span
      role="progressbar"
      aria-label={label}
      className="inline-block shrink-0 animate-spin rounded-full border-outline-variant border-t-primary"
      style={{ width: size, height: size, borderWidth: size >= 32 ? 4 : 2 }}
    />
  );
}

/** The same as a thin line, above content that stays visible. */
export function LinearProgress({ label }: { label: string }) {
  return (
    <div role="progressbar" aria-label={label} className="h-1 w-full overflow-hidden rounded-full bg-outline-variant">
      <div className="h-full w-1/3 animate-indeterminate rounded-full bg-primary" />
    </div>
  );
}

interface ProgressRingProps extends Omit<ComponentProps<"span">, "children" | "role" | "aria-label"> {
  /** Read out, so say what is in progress. */
  label: string;
  /** 0 to 100, or null while the length is unknown: the ring then turns. */
  value: number | null;
}

const ringSize = 32;
const ringStroke = 3;
const ringRadius = (ringSize - ringStroke) / 2;

/** Work of known length as a small ring with its percent inside. Other props go to the element, for a `Tooltip`. */
export function ProgressRing({ label, value, className = "", ...rest }: ProgressRingProps) {
  const circle = { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: "none", strokeWidth: ringStroke };
  return (
    <span
      {...rest}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value ?? undefined}
      className={`relative inline-flex size-8 shrink-0 items-center justify-center rounded-full ${className}`}
    >
      <svg
        aria-hidden
        viewBox={`0 0 ${ringSize} ${ringSize}`}
        className={`absolute inset-0 -rotate-90 ${value === null ? "animate-spin" : ""}`}
      >
        <circle {...circle} className="stroke-outline-variant" />
        <circle
          {...circle}
          pathLength={100}
          strokeDasharray={`${value ?? 25} 100`}
          strokeLinecap={value === 0 ? "butt" : "round"}
          className="stroke-primary transition-[stroke-dasharray]"
        />
      </svg>
      {value === null ? null : (
        <span aria-hidden className="text-label-s tabular-nums">
          {value}
        </span>
      )}
    </span>
  );
}
