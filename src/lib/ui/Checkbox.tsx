import type { ComponentProps } from "react";

/** A native checkbox in the M3 look: an 18 px box inside a 32 px target. */
export function Checkbox({ className = "", ...rest }: Omit<ComponentProps<"input">, "type">) {
  return (
    <span
      className={`state-layer relative inline-flex size-8 shrink-0 items-center justify-center rounded-full has-disabled:[--state-opacity:0%] ${className}`}
    >
      <input
        type="checkbox"
        {...rest}
        className="peer absolute inset-0 m-0 size-full cursor-pointer appearance-none rounded-full disabled:cursor-default"
      />
      <svg
        viewBox="0 0 18 18"
        aria-hidden="true"
        className="pointer-events-none size-[18px] rounded-[2px] border-2 border-on-surface-variant fill-none stroke-transparent stroke-[2.5] transition-colors peer-checked:border-primary peer-checked:bg-primary peer-checked:stroke-on-primary peer-disabled:border-on-surface/38 peer-checked:peer-disabled:border-transparent peer-checked:peer-disabled:bg-on-surface/38 peer-checked:peer-disabled:stroke-surface"
      >
        <path d="M3.5 9.5l3.5 3.5 7.5-8" />
      </svg>
    </span>
  );
}
