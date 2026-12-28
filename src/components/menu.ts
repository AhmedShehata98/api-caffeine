/** Class for a row in a Radix menu. Mark the current choice with `data-current`. */
export const menuItemClass =
  "state-layer flex min-h-10 cursor-pointer items-center gap-3 rounded-tag px-3 py-2 text-sm outline-none data-[current=true]:bg-primary-container data-[current=true]:text-on-primary-container data-[disabled]:cursor-default data-[disabled]:text-on-surface/38 pointer-coarse:min-h-12";

/** Added to `menuItemClass` for an action that deletes or removes something. */
export const menuDangerClass = "text-error";

export const menuContentClass =
  "z-50 max-h-[min(480px,var(--radix-popper-available-height))] min-w-48 overflow-y-auto rounded-card border border-outline-variant bg-surface-high p-1 shadow-level-2";

export const menuSeparatorClass = "my-1 h-px bg-outline-variant";
