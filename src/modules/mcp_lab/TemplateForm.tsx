import { useId } from "react";

import type { McpCompletion, McpTemplateInput, McpTemplateInputKind, McpTemplateState } from "../../lib/ipc/mcp";
import type { Result } from "../../lib/ipc/result";
import { fieldClass, selectClass } from "../../lib/ui/forms";
import { CompletionInput } from "./CompletionInput";

interface Props {
  source: string;
  inputs: McpTemplateInput[];
  state: McpTemplateState;
  enabled: boolean;
  onChange: (inputs: McpTemplateInput[]) => void;
  /** Null when the server offers no completions. */
  complete: ((name: string, inputs: McpTemplateInput[]) => Promise<Result<McpCompletion>>) | null;
}

const starting: Record<McpTemplateInputKind, string> = { text: "", list: "[]", object: "{}" };

const helper: Record<McpTemplateInputKind, string | null> = {
  text: null,
  list: 'JSON list, for example ["a", "b"].',
  object: 'JSON object, for example {"key": "value"}.',
};

function StructuredInput({
  input,
  error,
  enabled,
  onChange,
}: {
  input: McpTemplateInput;
  error: string | null;
  enabled: boolean;
  onChange: (text: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm">
        {input.name}
      </label>
      <textarea
        id={id}
        className={`${fieldClass} h-24 font-mono`}
        disabled={!enabled}
        maxLength={4096}
        value={input.text}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="text-xs text-on-surface-variant">{helper[input.kind]}</p>
      {error ? (
        <p role="alert" className="text-xs text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Inputs for the variables of a resource template. Port of `McpUriTemplateForm`. */
export function TemplateForm({ source, inputs, state, enabled, onChange, complete }: Props) {
  const set = (name: string, next: McpTemplateInput) =>
    onChange(inputs.map((input) => (input.name === name ? next : input)));
  const typeId = useId();
  return (
    <div className="space-y-3">
      <h3 className="font-medium">Template arguments</h3>
      <p className="truncate font-mono text-sm" title={source}>
        {source}
      </p>
      <p className="text-sm">
        Choose Text, List or Object. Lists and objects use JSON with string values. Unchecked variables and empty
        collections are omitted; included blank text is empty.
      </p>
      {state.variables.map((name) => {
        const index = inputs.findIndex((input) => input.name === name);
        const input = index < 0 ? null : inputs[index]!;
        const error = index < 0 ? null : (state.inputErrors[index] ?? null);
        return (
          <div key={name} className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                disabled={!enabled}
                checked={input !== null}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...inputs, { name, text: "", kind: "text" }]
                      : inputs.filter((item) => item.name !== name),
                  )
                }
              />
              <span className="truncate">Include {name}</span>
            </label>
            {input ? (
              <div className="space-y-2 pb-3">
                <label htmlFor={`${typeId}-${name}`} className="block text-sm">
                  {name} type
                </label>
                <select
                  id={`${typeId}-${name}`}
                  className={`${selectClass} h-10 w-full`}
                  disabled={!enabled}
                  value={input.kind}
                  onChange={(e) => {
                    const kind = e.target.value as McpTemplateInputKind;
                    if (kind !== input.kind) set(name, { name, kind, text: starting[kind] });
                  }}
                >
                  <option value="text">Text</option>
                  <option value="list">List</option>
                  <option value="object">Object</option>
                </select>
                {input.kind === "text" ? (
                  <CompletionInput
                    key={`${source}\u0000${name}`}
                    name={name}
                    label={name}
                    value={input.text}
                    contextToken={JSON.stringify(inputs)}
                    complete={complete ? () => complete(name, inputs) : null}
                    enabled={enabled}
                    errorText={error}
                    maxLength={4096}
                    onChange={(text) => set(name, { name, kind: "text", text })}
                  />
                ) : (
                  <StructuredInput
                    key={`${source}\u0000${name}\u0000${input.kind}`}
                    input={input}
                    error={error}
                    enabled={enabled}
                    onChange={(text) => set(name, { name, kind: input.kind, text })}
                  />
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
