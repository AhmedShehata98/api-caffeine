import { Plus } from "lucide-react";
import { useState } from "react";

import type { SavedRequest } from "../../requests/requests";
import type { Preview } from "../../../lib/ipc/bindings/pipeline";
import { validExpressions, type StepDetails } from "../../../lib/ipc/pipelines";
import { failureMessage } from "../../../lib/query";
import { Dialog, filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { smallTextButtonClass } from "../../../components/buttons";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { FieldBrowser } from "./FieldBrowser";
import type { StepSummary } from "../services/models";
import { fieldClass } from "./SaveDialog";
import { earlierSteps, environmentExpression, responseExpression } from "../services/variables";
import { useSampleFields } from "../hooks/useSampleFields";
import { useUsableVariables } from "../hooks/useUsableVariables";

export interface PickerContext {
  steps: StepSummary[];
  stepId: string;
  requests: Map<string, SavedRequest>;
  details: Record<string, StepDetails>;
  /** Response previews of this pipeline's latest run, by step ID. */
  previews: Record<string, Preview | null>;
}

interface Props {
  context: PickerContext;
  initial?: { stepId?: string | null; field?: string | null; suffix?: string };
  onPick: (expression: string) => void;
  onClose: () => void;
}

/** Chooses a variable or an earlier response. Port of `PipelineVariablePicker`. */
export function VariablePicker({ context, initial, onPick, onClose }: Props) {
  const environment = useUsableVariables();
  const [query, setQuery] = useState("");
  const [stepId, setStepId] = useState(initial?.stepId ?? "");
  const [field, setField] = useState(initial?.field ?? "body");
  const [path, setPath] = useState(initial?.suffix ?? "");
  const [error, setError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const showBrowser = useDialogValue(browsing);
  const needle = query.trim().toLowerCase();

  const earlier = earlierSteps(context.steps, context.stepId).filter(
    (s) =>
      s.name.toLowerCase().includes(needle) ||
      (context.requests.get(s.requestId)?.draft.method.toLowerCase().includes(needle) ?? false),
  );
  const source = earlier.find((s) => s.id === stepId);
  const hasPath = field === "body" || field === "headers";
  const expression = source ? responseExpression(source.id, field, hasPath ? path.trim() : "") : "";
  const schema = (source && context.details[source.id]?.schemaFields) || [];
  const samples = useSampleFields(source && context.previews[source.id]);
  const variables = environment.variables.filter((v) => v.key.toLowerCase().includes(needle));

  const insert = async () => {
    const valid = await validExpressions([expression]);
    if (valid.ok && valid.value[0]) onPick(expression);
    else setError('Enter a valid path, such as .token or ["token"].');
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Insert variable"
      width={488}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={onClose}>
            Cancel
          </button>
          {source ? (
            <button type="button" className={filledButtonClass} onClick={() => void insert()}>
              Insert step reference
            </button>
          ) : null}
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <input
          aria-label="Search variables and steps"
          placeholder="Search variables and steps"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setStepId("");
            setPath("");
            setError(null);
          }}
          className={fieldClass}
        />
        <p className="text-title-s">Environment variables</p>
        {!environment.selected ? (
          <p>Select an environment to see its variables.</p>
        ) : environment.loading ? (
          <p>Loading…</p>
        ) : environment.error ? (
          <p>
            {failureMessage(environment.error)}{" "}
            <button type="button" className={smallTextButtonClass} onClick={environment.retry}>
              Retry
            </button>
          </p>
        ) : environment.missing ? (
          <p>Selected environment is missing or inaccessible.</p>
        ) : variables.length === 0 ? (
          <p>{needle === "" ? "No available variables." : "No matching variables."}</p>
        ) : (
          <ul>
            {variables.map(({ key, secret }) => (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => onPick(environmentExpression(key))}
                  className="state-layer flex min-h-8 w-full items-center gap-2 rounded-card px-2 py-1 text-left focus-visible:-outline-offset-2"
                >
                  <span className="min-w-0 flex-1 truncate font-mono">{key}</span>
                  {secret ? <span className="text-xs text-on-surface-variant">Secret</span> : null}
                  <Plus size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-title-s">Earlier step response</p>
        {earlier.length === 0 ? (
          <p>{needle === "" ? "No earlier enabled steps." : "No matching earlier steps."}</p>
        ) : (
          <>
            <label className="block">
              Source step
              <select
                value={source ? stepId : ""}
                onChange={(event) => {
                  setStepId(event.target.value);
                  setPath("");
                  setError(null);
                }}
                className={fieldClass}
              >
                <option value="" disabled>
                  Choose a step
                </option>
                {earlier.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Response field
              <select
                value={field}
                onChange={(event) => {
                  setField(event.target.value);
                  setPath("");
                  setError(null);
                }}
                className={fieldClass}
              >
                <option value="body">JSON body</option>
                <option value="headers">Headers</option>
                <option value="status">Status</option>
                <option value="text">Text</option>
              </select>
            </label>
            {hasPath ? (
              <>
                {field === "body" && schema.length + samples.length > 0 ? (
                  <>
                    <button type="button" className={smallTextButtonClass} onClick={() => setBrowsing(true)}>
                      Browse response fields
                    </button>
                    {samples.length > 0 ? <p>Latest run sample · values masked.</p> : null}
                  </>
                ) : null}
                <label className="block">
                  Optional path
                  <input
                    value={path}
                    placeholder='.token or ["token"]'
                    onChange={(event) => {
                      setPath(event.target.value);
                      setError(null);
                    }}
                    className={`${fieldClass} font-mono`}
                  />
                </label>
              </>
            ) : null}
            {error === null ? (
              source ? (
                <>
                  <p className="truncate text-title-s">
                    {source.name} → response.{field}
                  </p>
                  <p className="font-mono text-xs break-all select-text">{expression}</p>
                </>
              ) : null
            ) : (
              <p role="alert" className="text-error">
                {error}
              </p>
            )}
            {samples.length === 0 ? <p>Response values are available after execution.</p> : null}
          </>
        )}
      </div>
      {showBrowser ? (
        <FieldBrowser
          samples={samples}
          schema={schema}
          selectedPath={path}
          onClose={() => setBrowsing(false)}
          onPick={(picked) => {
            setPath(picked);
            setError(null);
            setBrowsing(false);
          }}
        />
      ) : null}
    </Dialog>
  );
}
