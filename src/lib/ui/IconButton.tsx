import type { LucideIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { Tooltip } from "./Tooltip";

interface Props extends Omit<ComponentProps<"button">, "children" | "aria-label" | "title"> {
  icon: LucideIcon;
  /** Accessible name, and the tooltip unless `tooltip` says more. */
  label: string;
  /** Text of the tooltip, or null for none (the name is already on screen). */
  tooltip?: string | null;
  /** 40 px, 32 px in dense rows, or 24 px inside a tab or chip. */
  size?: "regular" | "dense" | "compact";
}

const sizes = {
  regular: { box: "size-10", icon: 20 },
  dense: { box: "size-8", icon: 18 },
  compact: { box: "size-6", icon: 16 },
};

/** An icon-only button: always named, always at least 24 px, 48 px on touch screens. */
export function IconButton({ icon: Icon, label, tooltip = label, size = "regular", className = "", ...rest }: Props) {
  const button = (
    <button
      type="button"
      aria-label={label}
      {...rest}
      className={`state-layer inline-flex shrink-0 items-center justify-center rounded-full text-on-surface-variant disabled:text-on-surface/38 pointer-coarse:size-12 ${sizes[size].box} ${className}`}
    >
      <Icon size={sizes[size].icon} aria-hidden />
    </button>
  );
  return tooltip === null ? button : <Tooltip text={tooltip}>{button}</Tooltip>;
}
