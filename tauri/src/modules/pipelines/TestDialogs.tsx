import { useState } from "react";

import { buildAssertion, type AssertionInput } from "../../lib/ipc/pipelines";
import type { Result } from "../../lib/ipc/result";
import { newStepId } from "./models";
import { fieldClass, SaveDialog } from "./SaveDialog";

interface AssertionProps {
  existing: AssertionInput | undefined;
  save: (assertion: unknown) => Promise<Result<unknown>>;
  onClose: () => void;
}

/** Port of `PipelineAssertionDialog`. */
export function AssertionDialog({ existing, save, onClose }: AssertionProps) {
  const [form, setForm] = useState<AssertionInput>(
    () =>
      existing ?? {
        id: newStepId().replace("s_", "a_"),
        source: "status",
        operator: "equals",
        enabled: true,
        path: "$",
        expected: "200",
        maximum: "299",
      },
  );
  const set = (change: Partial<AssertionInput>) => setForm((current) => ({ ...current, ...change }));
  const body = form.source === "body";
  const range = form.operator === "in_range";

  return (
    <SaveDialog
      title={existing ? "Edit assertion" : "Add assertion"}
      confirmLabel="Save assertion"
      width={508}
      onClose={onClose}
      save={async () => {
        const built = await buildAssertion(form);
        return built.ok ? save(built.value) : built;
      }}
    >
      {(saving) => (
        <>
          <label className="block">
            Response
            <select
              value={form.source}
              disabled={saving}
              onChange={(event) =>
                set({
                  source: event.target.value,
                  operator: "equals",
                  expected: event.target.value === "status" ? "200" : "null",
                })
              }
              className={fieldClass}
            >
              <option value="status">Status code</option>
              <option value="body">JSON body</option>
            </select>
          </label>
          <label className="block">
            Check
            <select
              value={form.operator}
              disabled={saving}
              onChange={(event) => set({ operator: event.target.value })}
              className={fieldClass}
            >
              <option value="equals">Equals</option>
              {body ? <option value="exists">Exists</option> : <option value="in_range">In range</option>}
            </select>
          </label>
          {body ? (
            <label className="block">
              JSON path
              <input
                value={form.path}
                placeholder="$.data.id"
                disabled={saving}
                onChange={(event) => set({ path: event.target.value })}
                className={`${fieldClass} font-mono`}
              />
            </label>
          ) : null}
          {form.operator === "exists" ? null : (
            <label className="block">
              {body ? "Expected JSON value" : range ? "Minimum status" : "Expected status"}
              {body ? (
                <textarea
                  rows={3}
                  spellCheck={false}
                  value={form.expected}
                  disabled={saving}
                  onChange={(event) => set({ expected: event.target.value })}
                  className={`${fieldClass} font-mono text-xs`}
                />
              ) : (
                <input
                  value={form.expected}
                  disabled={saving}
                  onChange={(event) => set({ expected: event.target.value })}
                  className={fieldClass}
                />
              )}
            </label>
          )}
          {range ? (
            <label className="block">
              Maximum status
              <input
                value={form.maximum}
                disabled={saving}
                onChange={(event) => set({ maximum: event.target.value })}
                className={fieldClass}
              />
            </label>
          ) : null}
          <label className="flex items-center justify-between">
            Enabled
            <input
              type="checkbox"
              role="switch"
              checked={form.enabled}
              disabled={saving}
              onChange={(event) => set({ enabled: event.target.checked })}
            />
          </label>
        </>
      )}
    </SaveDialog>
  );
}

interface PathsProps {
  initial: string;
  save: (text: string) => Promise<Result<unknown>>;
  onClose: () => void;
}

/** Port of `PipelineSensitivePathsDialog`. Rust parses the lines when saving. */
export function SensitivePathsDialog({ initial, save, onClose }: PathsProps) {
  const [text, setText] = useState(initial);
  return (
    <SaveDialog
      title="Sensitive response paths"
      confirmLabel="Save paths"
      width={528}
      onClose={onClose}
      save={() => save(text)}
    >
      {(saving) => (
        <>
          <p>
            Enter one exact response path per line. Marked values are hidden in previews and treated as sensitive in
            later steps.
          </p>
          <label className="block">
            Response paths
            <textarea
              rows={6}
              spellCheck={false}
              value={text}
              placeholder={'body.data.token\nheaders["X-Session"]\ntext'}
              disabled={saving}
              onChange={(event) => setText(event.target.value)}
              className={`${fieldClass} font-mono text-xs`}
            />
          </label>
          <p>Use body, headers, text or status. Leave empty to clear.</p>
        </>
      )}
    </SaveDialog>
  );
}
