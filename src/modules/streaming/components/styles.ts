/** Looks used in the Streaming section only (UI_UX_SPEC.md §2). */

/** A pane: rounded and apart from its neighbours. */
export const paneClass = "rounded-3xl bg-stream-pane";

/** A list in segments: small gaps, round at the two ends. Put it on the `ul`; each `li` holds one child. */
export const segmentedListClass =
  "flex flex-col gap-0.5 [&>li>*]:rounded-sm [&>li>*]:bg-stream-raise [&>li:first-child>*]:rounded-t-2xl [&>li:last-child>*]:rounded-b-2xl";

/** A rounded box around a field, which shows the focus of what is inside. */
export const pillClass =
  "flex items-center rounded-full border border-input-border bg-stream-well focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-primary";

const tonal =
  "state-layer inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-secondary-container text-label-l text-on-secondary-container disabled:bg-on-surface/12 disabled:text-on-surface/38";

export const tonalButtonClass = `${tonal} h-10 px-5`;
export const smallTonalButtonClass = `${tonal} h-8 px-4`;
/** The main action of the connection bar. */
export const largeTonalButtonClass = `${tonal} h-12 px-6`;
