/** Look of the text buttons, as M3 names them. Height 40, or 32 with `small`. */
const base =
  "state-layer inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full text-label-l disabled:text-on-surface/38 pointer-coarse:min-h-12";
const regular = `${base} h-10`;
const small = `${base} h-8`;

const text = "text-primary hover:text-primary-strong focus-visible:text-primary-strong";
/* Black instead of the label colour as the state tint: it keeps the label above 4.5:1 in both themes. */
const solid = "[--state-color:var(--c-scrim)] disabled:bg-on-surface/12";
const outlined = "border border-input-border text-on-surface disabled:border-on-surface/12";

export const textButtonClass = `${regular} px-4 ${text}`;
export const filledButtonClass = `${regular} px-5 bg-primary text-on-primary ${solid}`;
export const dangerButtonClass = `${regular} px-5 bg-error text-on-error ${solid}`;
export const outlinedButtonClass = `${regular} px-5 ${outlined}`;

export const smallTextButtonClass = `${small} px-3 ${text}`;
export const smallFilledButtonClass = `${small} px-4 bg-primary text-on-primary ${solid}`;
export const smallDangerButtonClass = `${small} px-4 bg-error text-on-error ${solid}`;
export const smallOutlinedButtonClass = `${small} px-3 ${outlined}`;
