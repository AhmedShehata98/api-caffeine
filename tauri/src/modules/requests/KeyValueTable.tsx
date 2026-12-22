import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { Tooltip } from "../../lib/ui/Tooltip";
import { formatBulk, parseBulk } from "./bulkEdit";
import { newRow, type KeyValue } from "./models";

interface Props {
  items: KeyValue[];
  onChange: (items: KeyValue[]) => void;
  /** What the table is for, for screen readers ("Params", "Headers", ...). */
  label: string;
}

const cell =
  "h-9 min-w-0 flex-1 rounded-card border border-outline bg-surface px-3 font-mono text-[13px] outline-none focus:border-primary";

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
          className="rounded-full px-3 py-1 text-sm text-primary hover:bg-surface-high"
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
              <input
                type="checkbox"
                aria-label="Enabled"
                checked={item.enabled}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))}
                className="size-5 accent-primary"
              />
              <input
                aria-label="Key"
                placeholder="Key"
                value={item.key}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}
                className={cell}
              />
              <input
                aria-label="Value"
                placeholder="Value"
                value={item.value}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                className={cell}
              />
              <Tooltip text="Delete">
                <button
                  type="button"
                  aria-label="Delete"
                  onClick={() => onChange(items.filter((_, j) => j !== i))}
                  className="rounded-full p-1.5 text-on-surface-variant hover:bg-surface-high"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </Tooltip>
            </div>
          ))}
          <div>
            <button
              type="button"
              onClick={() => onChange([...items, newRow()])}
              className="flex items-center gap-2 rounded-full px-3 py-2 text-sm text-primary hover:bg-surface-high"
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
            className="size-full resize-none rounded-card border border-outline bg-surface p-3 font-mono text-[13px] outline-none focus:border-primary"
          />
        </div>
      )}
    </div>
  );
}
