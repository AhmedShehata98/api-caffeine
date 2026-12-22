import { Eye, EyeOff, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { askConfirm } from "../../lib/ui/dialogs";
import { Tooltip } from "../../lib/ui/Tooltip";
import { newVariable, type EnvironmentVariable } from "./models";

interface Props {
  variables: EnvironmentVariable[];
  onChange: (variables: EnvironmentVariable[]) => void;
}

const input =
  "h-9 min-w-0 flex-1 rounded-card border border-outline bg-surface px-3 font-mono text-[13px] outline-none focus:border-primary";
const iconButton = "rounded-full p-1.5 text-on-surface-variant hover:bg-surface-high";

/** Key, value, secret and enabled for each variable. Port of `VariableTable`. */
export function VariableTable({ variables, onChange }: Props) {
  return (
    <div className="flex flex-col gap-1 p-2">
      {variables.map((variable, i) => (
        <VariableRow
          // Rows are told apart by position, as in the Flutter table.
          // oxlint-disable-next-line react/no-array-index-key
          key={i}
          variable={variable}
          onChange={(next) => onChange(variables.map((v, j) => (j === i ? next : v)))}
          onDelete={() => onChange(variables.filter((_, j) => j !== i))}
        />
      ))}
      <div>
        <button
          type="button"
          onClick={() => onChange([...variables, newVariable()])}
          className="flex items-center gap-2 rounded-full px-3 py-2 text-sm text-primary hover:bg-surface-high"
        >
          <Plus size={18} aria-hidden /> Add variable
        </button>
      </div>
    </div>
  );
}

function VariableRow({
  variable,
  onChange,
  onDelete,
}: {
  variable: EnvironmentVariable;
  onChange: (variable: EnvironmentVariable) => void;
  onDelete: () => void;
}) {
  const [revealed, setRevealed] = useState(false);

  const toggleSecret = async () => {
    if (variable.secret && variable.value !== "") {
      const confirmed = await askConfirm({
        title: "Stop keeping this value secret?",
        message:
          "The value will be saved to your project in plain text and shown to everyone who can open this environment.",
        confirmLabel: "Make public",
      });
      if (!confirmed) return;
    }
    setRevealed(false);
    onChange({ ...variable, secret: !variable.secret, missingOnDevice: false });
  };

  return (
    <div className="flex items-center gap-2">
      <input
        type="checkbox"
        aria-label="Enabled"
        checked={variable.enabled}
        onChange={(e) => onChange({ ...variable, enabled: e.target.checked })}
        className="size-5 accent-primary"
      />
      <input
        aria-label="Key"
        placeholder="Key"
        value={variable.key}
        onChange={(e) => onChange({ ...variable, key: e.target.value })}
        className={input}
      />
      <div className="relative flex min-w-0 flex-1">
        <input
          aria-label="Value"
          type={variable.secret && !revealed ? "password" : "text"}
          autoComplete="off"
          placeholder={variable.missingOnDevice ? "Not set on this device" : "Value"}
          value={variable.value}
          onChange={(e) => onChange({ ...variable, value: e.target.value, missingOnDevice: false })}
          className={`${input} ${variable.secret ? "pr-10" : ""}`}
        />
        {variable.secret ? (
          <button
            type="button"
            aria-label={revealed ? "Hide value" : "Show value"}
            onClick={() => setRevealed((r) => !r)}
            className={`${iconButton} absolute top-1 right-1`}
          >
            {revealed ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
          </button>
        ) : null}
      </div>
      <Tooltip text={variable.secret ? "Secret (on)" : "Secret (off)"}>
        <button
          type="button"
          aria-label={variable.secret ? "Secret (on)" : "Secret (off)"}
          aria-pressed={variable.secret}
          onClick={() => void toggleSecret()}
          className={`${iconButton} ${variable.secret ? "text-primary" : ""}`}
        >
          {variable.secret ? <Lock size={18} aria-hidden /> : <LockOpen size={18} aria-hidden />}
        </button>
      </Tooltip>
      <Tooltip text="Delete">
        <button type="button" aria-label="Delete variable" onClick={onDelete} className={iconButton}>
          <Trash2 size={18} aria-hidden />
        </button>
      </Tooltip>
    </div>
  );
}
