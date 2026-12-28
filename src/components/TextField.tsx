import { CircleAlert } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";

import { errorTextClass, fieldClass } from "./forms";

interface Shared {
  label: string;
  /** Replaces the helper text and marks the field invalid. */
  error?: string | null;
  helper?: string;
}

function useFieldIds(error: string | null | undefined, helper: string | undefined) {
  const id = useId();
  const note = error ?? helper;
  return { id, noteId: `${id}-note`, described: note ? `${id}-note` : undefined };
}

function Frame({ label, error, helper, id, noteId, children }: Shared & { id: string; noteId: string; children: ReactNode }) {
  return (
    <div className="text-sm">
      <label htmlFor={id} className="mb-1 block text-on-surface-variant">
        {label}
      </label>
      {children}
      {error ? (
        <p id={noteId} role="alert" className={`mt-1 flex items-start gap-1 ${errorTextClass}`}>
          <CircleAlert size={14} aria-hidden className="mt-px shrink-0" />
          {error}
        </p>
      ) : helper ? (
        <p id={noteId} className="mt-1 text-xs text-on-surface-variant">
          {helper}
        </p>
      ) : null}
    </div>
  );
}

/** A labelled text field with helper or error text, linked for screen readers. */
export function TextField({ label, error, helper, className = "", ...rest }: Shared & ComponentProps<"input">) {
  const { id, noteId, described } = useFieldIds(error, helper);
  return (
    <Frame label={label} error={error} helper={helper} id={id} noteId={noteId}>
      <input {...rest} id={id} aria-invalid={error ? true : undefined} aria-describedby={described} className={`${fieldClass} ${className}`} />
    </Frame>
  );
}

/** A labelled native select, same rules as `TextField`. */
export function SelectField({ label, error, helper, className = "", children, ...rest }: Shared & ComponentProps<"select">) {
  const { id, noteId, described } = useFieldIds(error, helper);
  return (
    <Frame label={label} error={error} helper={helper} id={id} noteId={noteId}>
      <select {...rest} id={id} aria-invalid={error ? true : undefined} aria-describedby={described} className={`${fieldClass} ${className}`}>
        {children}
      </select>
    </Frame>
  );
}
