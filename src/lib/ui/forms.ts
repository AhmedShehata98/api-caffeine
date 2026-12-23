/** Look of a text field or select: every state, no size. Combine with a height and padding. */
export const controlClass =
  "rounded-card border border-input-border bg-surface text-sm text-on-surface transition-colors placeholder:text-on-surface-variant hover:border-on-surface focus:border-primary focus:outline-2 focus:-outline-offset-2 focus:outline-primary aria-invalid:border-error aria-invalid:focus:outline-error disabled:border-on-surface/12 disabled:text-on-surface/38";

/** A field that fills its container. */
export const fieldClass = `h-10 w-full px-3 ${controlClass}`;

/** A field or cell in a dense row or toolbar. */
export const denseFieldClass = `h-8 min-w-0 px-2 ${controlClass}`;

export const selectClass = `h-8 pl-2 pr-1 ${controlClass}`;

export const textAreaClass = `block w-full px-3 py-2 ${controlClass}`;

export const errorTextClass = "text-xs text-error";
