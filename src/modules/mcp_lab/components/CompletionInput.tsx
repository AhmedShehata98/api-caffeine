import { useState } from "react";

import type { Failure } from "../../../lib/failure";
import type { McpCompletion } from "../../../lib/ipc/mcp";
import type { Result } from "../../../lib/ipc/result";
import { smallTextButtonClass } from "../../../components/buttons";
import { TextField } from "../../../components/TextField";

interface Props {
  /** The argument this field fills; the Suggest button names it. */
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Changes whenever another input of the same request changes. */
  contextToken: string;
  /** Null when the server offers no completions. */
  complete: (() => Promise<Result<McpCompletion>>) | null;
  enabled: boolean;
  helperText?: string | null;
  errorText?: string | null;
  maxLength?: number;
}

interface Suggestions {
  /** The input and context these were asked for. A change makes them stale. */
  token: string;
  loading: boolean;
  result: Result<McpCompletion> | null;
}

const message = (failure: Failure) => failure.message;

/** A text field with explicit, memory-only suggestions. Port of `McpCompletionTextInput`. */
export function CompletionInput({
  name,
  label,
  value,
  onChange,
  contextToken,
  complete,
  enabled,
  helperText,
  errorText,
  maxLength,
}: Props) {
  const token = `${enabled ? 1 : 0}\u0000${contextToken}\u0000${value}`;
  const [asked, setAsked] = useState<Suggestions | null>(null);
  const current = asked?.token === token ? asked : null;
  const loading = current?.loading ?? false;
  const completion = current?.result?.ok ? current.result.value : null;

  const load = async () => {
    if (complete === null) return;
    setAsked({ token, loading: true, result: null });
    const result = await complete();
    setAsked((now) => (now?.token === token ? { token, loading: false, result } : now));
  };

  return (
    <div className="space-y-1">
      <TextField
        label={label}
        helper={helperText ?? undefined}
        error={errorText}
        disabled={!enabled}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {complete === null ? null : (
        <>
          <button
            type="button"
            className={`${smallTextButtonClass} -ml-3`}
            disabled={!enabled || loading}
            onClick={() => void load()}
          >
            {loading ? "Loading suggestions…" : `Suggest ${name}`}
          </button>
          {current?.result && !current.result.ok ? (
            <p role="alert" className="text-sm text-error">{message(current.result.failure)}</p>
          ) : null}
          {completion ? (
            <div className="space-y-1">
              <p className="truncate text-sm">
                {completion.values.length === 0
                  ? "No suggestions returned."
                  : `${completion.values.length} suggestions${completion.total === null ? "" : ` of ${completion.total}`}`}
              </p>
              {completion.values.length > 0 ? (
                <ul className="max-h-48 overflow-y-auto rounded-card border border-outline-variant">
                  {completion.values.map((suggestion, index) => (
                    <li key={`${index}-${suggestion}`}>
                      <button
                        type="button"
                        disabled={!enabled}
                        onClick={() => onChange(suggestion)}
                        className="state-layer block w-full truncate px-3 py-2 text-left text-sm focus-visible:-outline-offset-2 disabled:text-on-surface/38"
                      >
                        {suggestion === "" ? "(empty text)" : suggestion}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {completion.hasMore ? (
                <p className="text-sm">
                  More matches are available. Refine the text and request suggestions again.
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
