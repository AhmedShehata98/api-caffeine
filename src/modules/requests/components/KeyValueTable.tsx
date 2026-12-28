import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { smallTextButtonClass } from "../../../components/buttons";
import { Checkbox } from "../../../components/Checkbox";
import { controlClass, textAreaClass } from "../../../components/forms";
import { IconButton } from "../../../components/IconButton";
import { formatBulk, parseBulk } from "../services/bulkEdit";
import { newRow, type KeyValue } from "../services/models";

interface Props {
  items: KeyValue[];
  onChange: (items: KeyValue[]) => void;
  /** What the table is for, for screen readers ("Params", "Headers", ...). */
  label: string;
}

const cell = `h-9 min-w-0 flex-1 px-3 font-mono ${controlClass}`;

/** What a screen reader calls the row: its key, or its place while the key is empty. */
const rowName = (item: KeyValue, index: number) => (item.key.trim() === "" ? `row ${index + 1}` : item.key.trim());

/** Rows of key, value and an on/off box, or the same as text lines. Port of `KeyValueTable`. */
export function KeyValueTable({ items, onChange, label }: Props) {
  const [bulk, setBulk] = useState<string | null>(null);
  const toggleBulk = () => setBulk(bulk === null ? formatBulk(items) : null);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex justify-end px-2 pt-1">
        <button
          type="button"
          onClick={toggleBulk}
          className={smallTextButtonClass}
        >
          {bulk === null ? "Bulk Edit" : "Key-Value Edit"}
        </button>
      </div>
      {bulk === null ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2" role="group" aria-label={label}>
          {items.map((item, i) => (
            <div
              // Rows are told apart by position, as in the Flutter table.
              // oxlint-disable-next-line react/no-array-index-key
              key={i}
              className="flex items-center gap-2"
            >
              <Checkbox
                aria-label={`Enabled, ${rowName(item, i)}`}
                checked={item.enabled}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))}
              />
              <input
                aria-label={`Key, row ${i + 1}`}
                placeholder="Key"
                value={item.key}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}
                className={cell}
              />
              <input
                aria-label={`Value, ${rowName(item, i)}`}
                placeholder="Value"
                value={item.value}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                className={cell}
              />
              <IconButton
                icon={Trash2}
                label={`Delete ${rowName(item, i)}`}
                tooltip="Delete"
                size="dense"
                onClick={() => onChange(items.filter((_, j) => j !== i))}
              />
            </div>
          ))}
          <div>
            <button
              type="button"
              onClick={() => onChange([...items, newRow()])}
              className={smallTextButtonClass}
            >
              <Plus size={18} aria-hidden /> Add
            </button>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 p-2">
          <textarea
            aria-label={`${label} as text`}
            value={bulk}
            // The text is loaded once when entering; typing then owns it, so the cursor does not jump.
            onChange={(e) => {
              setBulk(e.target.value);
              onChange(parseBulk(e.target.value));
            }}
            placeholder="key: value, one per line (start with # to disable)"
            spellCheck={false}
            className={`h-full resize-none font-mono ${textAreaClass}`}
          />
        </div>
      )}
    </div>
  );
}
