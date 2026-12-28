import { Eye, EyeOff, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { askConfirm } from "../../../components/dialog/dialogs";
import { smallTextButtonClass } from "../../../components/buttons";
import { Checkbox } from "../../../components/Checkbox";
import { controlClass } from "../../../components/forms";
import { IconButton } from "../../../components/IconButton";
import { newVariable, type EnvironmentVariable } from "../services/models";

interface Props {
  variables: EnvironmentVariable[];
  onChange: (variables: EnvironmentVariable[]) => void;
}

const input = `h-9 min-w-0 flex-1 px-3 font-mono ${controlClass}`;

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
          index={i}
          onChange={(next) => onChange(variables.map((v, j) => (j === i ? next : v)))}
          onDelete={() => onChange(variables.filter((_, j) => j !== i))}
        />
      ))}
      <div>
        <button
          type="button"
          onClick={() => onChange([...variables, newVariable()])}
          className={smallTextButtonClass}
        >
          <Plus size={18} aria-hidden /> Add variable
        </button>
      </div>
    </div>
  );
}

function VariableRow({
  variable,
  index,
  onChange,
  onDelete,
}: {
  variable: EnvironmentVariable;
  index: number;
  onChange: (variable: EnvironmentVariable) => void;
  onDelete: () => void;
}) {
  const [revealed, setRevealed] = useState(false);
  // What a screen reader calls the row: its key, or its place while the key is empty.
  const name = variable.key.trim() === "" ? `row ${index + 1}` : variable.key.trim();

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
      <Checkbox
        aria-label={`Enabled, ${name}`}
        checked={variable.enabled}
        onChange={(e) => onChange({ ...variable, enabled: e.target.checked })}
      />
      <input
        aria-label={`Key, row ${index + 1}`}
        placeholder="Key"
        value={variable.key}
        onChange={(e) => onChange({ ...variable, key: e.target.value })}
        className={input}
      />
      <div className="relative flex min-w-0 flex-1">
        <input
          aria-label={`Value, ${name}`}
          type={variable.secret && !revealed ? "password" : "text"}
          autoComplete="off"
          placeholder={variable.missingOnDevice ? "Not set on this device" : "Value"}
          value={variable.value}
          onChange={(e) => onChange({ ...variable, value: e.target.value, missingOnDevice: false })}
          className={`${input} ${variable.secret ? "pr-10" : ""}`}
        />
        {variable.secret ? (
          <IconButton
            icon={revealed ? EyeOff : Eye}
            label={`${revealed ? "Hide" : "Show"} value, ${name}`}
            tooltip={revealed ? "Hide value" : "Show value"}
            size="dense"
            onClick={() => setRevealed((r) => !r)}
            className="absolute! top-0.5 right-1 pointer-coarse:top-0"
          />
        ) : null}
      </div>
      <IconButton
        icon={variable.secret ? Lock : LockOpen}
        label={`Secret, ${name}`}
        tooltip={variable.secret ? "Secret: kept on this device" : "Not secret: saved to the project"}
        size="dense"
        aria-pressed={variable.secret}
        onClick={() => void toggleSecret()}
        className={variable.secret ? "text-primary" : ""}
      />
      <IconButton icon={Trash2} label={`Delete variable, ${name}`} tooltip="Delete" size="dense" onClick={onDelete} />
    </div>
  );
}
