import { Check, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { fieldClass } from "../../../../components/forms";
import { TextField } from "../../../../components/TextField";
import { suggestStreamFields, type StreamField, type StreamMapping, type StreamPreview } from "../../../../lib/ipc/stream";
import { Sheet } from "./Sheet";

interface Props {
  kind: StreamPreview;
  mapping: StreamMapping;
  connectionId: string;
  /** The session whose messages the suggestions come from. */
  session: number;
  head: number;
  onChange: (mapping: StreamMapping) => void;
  onClose: () => void;
}

const fields = {
  answer: [{ key: "text", label: "Text" }],
  notices: [
    { key: "title", label: "Title" },
    { key: "text", label: "Text" },
    { key: "level", label: "Level" },
  ],
  values: [],
  chat: [
    { key: "text", label: "Text" },
    { key: "sender", label: "Sender" },
    { key: "when", label: "Show when" },
    { key: "send", label: "Send as" },
  ],
} as const;

/** Fields that are not a path into a message. */
const hints: Partial<Record<keyof StreamMapping, string>> = {
  when: "A path and a value, such as $.type = message. Empty shows all.",
  send: "What goes out from the chat, with {{text}} and {{$id}}.",
};

interface PathProps {
  label: string;
  list: string;
  value: string;
  /** What the messages hold at this path; `undefined` when none has it. */
  sample: string | undefined;
  onChange: (value: string) => void;
}

/** A path into a message, with what it finds under it. */
function PathField({ label, list, value, sample, onChange }: PathProps) {
  const id = useId();
  const Mark = sample === undefined ? X : Check;
  return (
    <div className="text-sm">
      <label htmlFor={id} className="mb-1 block text-on-surface-variant">
        {label}
      </label>
      <input
        id={id}
        list={list}
        value={value}
        aria-describedby={value ? `${id}-found` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={`${fieldClass} font-mono`}
      />
      {value ? (
        <p
          id={`${id}-found`}
          className={`mt-1 flex items-center gap-1 text-xs ${sample === undefined ? "text-status-4xx" : "text-on-surface-variant"}`}
        >
          <Mark size={14} aria-hidden className="shrink-0" />
          <span className="min-w-0 truncate">{sample ?? "Not in the messages seen so far"}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Which part of each message the preview reads. */
export function FieldsPanel({ kind, mapping, connectionId, session, head, onChange, onClose }: Props) {
  const [found, setFound] = useState<StreamField[]>([]);
  /** The number paths as typed; blank lines stay while editing. */
  const [numbers, setNumbers] = useState(mapping.values.join(", "));
  const listId = useId();
  const panel = useRef<HTMLElement>(null);

  // A new head is not worth another look each time; the first few messages show the shape.
  const looked = Math.min(head, 50);
  useEffect(() => {
    let stale = false;
    void suggestStreamFields(connectionId, session).then((result) => {
      if (!stale && result.ok) setFound(result.value);
    });
    return () => {
      stale = true;
    };
  }, [connectionId, session, looked]);

  useEffect(() => {
    panel.current?.querySelector("input")?.focus();
  }, []);

  const sample = (path: string) => found.find((field) => field.path === path.trim())?.sample;

  return (
    <Sheet ref={panel} title="Fields" onClose={onClose}>
      <div className="flex flex-col gap-3 px-3.5 pb-3.5">
        <p className="text-xs text-on-surface-variant">
          Leave a field empty to use the usual names. A path looks like <code className="font-mono">$.body.text</code>.
        </p>
        <datalist id={listId}>
          {found.map((field) => (
            <option key={field.path} value={field.path}>
              {field.sample}
            </option>
          ))}
        </datalist>
        {fields[kind].map(({ key, label }) => {
          const change = (value: string) => onChange({ ...mapping, [key]: value });
          return hints[key] ? (
            <TextField
              key={key}
              label={label}
              value={mapping[key]}
              helper={hints[key]}
              onChange={(e) => change(e.target.value)}
            />
          ) : (
            <PathField key={key} label={label} list={listId} value={mapping[key]} sample={sample(mapping[key])} onChange={change} />
          );
        })}
        {kind === "values" ? (
          <TextField
            label="Number paths, separated by commas"
            list={listId}
            value={numbers}
            onChange={(e) => {
              setNumbers(e.target.value);
              onChange({ ...mapping, values: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) });
            }}
          />
        ) : null}
        {found.length > 0 ? (
          <div>
            <h3 className="text-xs font-medium">Found in the messages</h3>
            <dl className="text-xs">
              {found.map((field) => (
                <div key={field.path} className="flex gap-2">
                  <dt className="shrink-0 font-mono">{field.path}</dt>
                  <dd className="min-w-0 truncate text-on-surface-variant">{field.sample}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}
