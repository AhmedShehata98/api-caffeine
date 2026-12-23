/**
 * Look of a tab (M3 secondary tab): a 2 px line under the selected one. The line is always there,
 * clear when not selected, so the label never moves. Works for Radix tabs and plain ones.
 */
export const tabClass =
  "state-layer inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-4 text-title-s text-on-surface-variant -outline-offset-2 focus-visible:-outline-offset-2 data-[state=active]:border-primary data-[state=active]:text-on-surface disabled:text-on-surface/38 pointer-coarse:h-12";

export const tabListClass = "scrollbar-none flex shrink-0 overflow-x-auto border-b border-outline-variant";
