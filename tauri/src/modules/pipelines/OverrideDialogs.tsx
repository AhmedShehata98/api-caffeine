import { useState } from "react";

import { buildOverride, type BodyView, type OverrideInput, type OverrideView } from "../../lib/ipc/pipelines";
import type { Result } from "../../lib/ipc/result";
import { BindingField } from "./BindingField";
import { fieldClass, SaveDialog } from "./SaveDialog";
import type { PickerContext } from "./VariablePicker";

type Save = (item: unknown) => Promise<Result<unknown>>;

/** Rust checks the input and writes the stored form; then it is saved. */
async function store(input: OverrideInput, save: Save): Promise<Result<unknown>> {
  const item = await buildOverride(input);
  return item.ok ? save(item.value) : item;
}

export type KeyedKind = "header" | "query" | "url";

const names: Record<KeyedKind, string> = { header: "header", query: "query", url: "URL" };

interface KeyedProps {
  kind: KeyedKind;
  existing: OverrideView | undefined;
  context: PickerContext;
  save: Save;
  onClose: () => void;
}

/** Port of `PipelineOverrideDialog`. */
export function KeyedOverrideDialog({ kind, existing, context, save, onClose }: KeyedProps) {
  const [name, setName] = useState(existing?.name ?? "");
  const [value, setValue] = useState(existing?.value ?? "");
  const [remove, setRemove] = useState(existing?.removed ?? false);
  const url = kind === "url";
  return (
    <SaveDialog
      title={`${existing ? "Edit" : "Add"} ${names[kind]} override`}
      confirmLabel="Save override"
      width={468}
      onClose={onClose}
      save={() => store(kind === "url" ? { kind, value } : { kind, name, remove, value }, save)}
    >
      {(saving) => (
        <>
          {url ? null : (
            <>
              <label className="block">
                {kind === "header" ? "Header name" : "Parameter name"}
                <input
                  autoFocus={!existing}
                  readOnly={existing !== undefined}
                  disabled={saving}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={fieldClass}
                />
              </label>
              <label className="block">
                Operation
                <select
                  value={remove ? "remove" : "set"}
                  disabled={saving}
                  onChange={(event) => setRemove(event.target.value === "remove")}
                  className={fieldClass}
                >
                  <option value="set">Set value</option>
                  <option value="remove">
                    {kind === "header" ? "Remove inherited header" : "Remove inherited parameter"}
                  </option>
                </select>
              </label>
              {kind === "query" ? <p>Applies to all parameters with this exact name.</p> : null}
            </>
          )}
          {!remove || url ? (
            <BindingField
              label={url ? "URL or variable expression" : "Value or variable expression"}
              value={value}
              onChange={setValue}
              context={context}
              disabled={saving}
              autoFocus={url}
            />
          ) : null}
        </>
      )}
    </SaveDialog>
  );
}

interface BodyProps {
  body: BodyView;
  context: PickerContext;
  save: Save;
  onClose: () => void;
}

/** Port of `PipelineBodyOverrideDialog`. */
export function BodyOverrideDialog({ body, context, save, onClose }: BodyProps) {
  const json = body.bodyType === "json";
  const canReplace = json || body.bodyType === "raw" || body.bodyType === "none";
  const [value, setValue] = useState(body.current?.text ?? (json ? "{}" : ""));
  const [interpret, setInterpret] = useState(body.current?.interpretBindings ?? true);
  const [remove, setRemove] = useState(body.state === "removed" || !canReplace);
  const input = (): OverrideInput => {
    if (remove) return { kind: "removeBody" };
    return json ? { kind: "jsonBody", text: value, interpretBindings: interpret } : { kind: "rawBody", text: value };
  };
  return (
    <SaveDialog
      title={body.state === "inherited" ? "Add body override" : "Edit body override"}
      confirmLabel="Save override"
      width={548}
      onClose={onClose}
      save={() => store(input(), save)}
    >
      {(saving) => (
        <>
          <label className="block">
            Operation
            <select
              value={remove ? "remove" : "set"}
              disabled={saving}
              onChange={(event) => setRemove(event.target.value === "remove")}
              className={fieldClass}
            >
              {canReplace ? <option value="set">Replace body</option> : null}
              <option value="remove">Remove inherited body</option>
            </select>
          </label>
          {canReplace ? null : <p>Body replacement is not supported for form-encoded requests.</p>}
          {!remove && canReplace ? (
            <>
              {json ? (
                <label className="flex items-center justify-between">
                  Resolve variables in JSON strings
                  <input
                    type="checkbox"
                    role="switch"
                    checked={interpret}
                    disabled={saving}
                    onChange={(event) => setInterpret(event.target.checked)}
                  />
                </label>
              ) : null}
              {!json || interpret ? (
                <BindingField
                  label={json ? "JSON body" : "Raw body"}
                  value={value}
                  onChange={setValue}
                  context={context}
                  disabled={saving}
                  json={json}
                  rows={8}
                />
              ) : (
                <label className="block">
                  JSON body
                  <textarea
                    rows={8}
                    spellCheck={false}
                    value={value}
                    disabled={saving}
                    onChange={(event) => setValue(event.target.value)}
                    className={`${fieldClass} font-mono text-xs`}
                  />
                </label>
              )}
            </>
          ) : null}
        </>
      )}
    </SaveDialog>
  );
}
