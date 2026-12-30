import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { IconButton } from "../../../../components/IconButton";
import { TextField } from "../../../../components/TextField";
import { suggestStreamFields, type StreamField, type StreamMapping, type StreamPreview } from "../../../../lib/ipc/stream";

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
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.querySelector("input")?.focus();
    return () => opener?.focus?.();
  }, []);

  const sample = (path: string) => found.find((field) => field.path === path.trim())?.sample;

  return (
    <section
      ref={panel}
      aria-label="Fields"
      className="flex h-full min-h-0 flex-col"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="flex items-center gap-2 border-b border-outline-variant px-3 py-1">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">Fields</h2>
        <IconButton icon={X} label="Close fields" size="dense" onClick={onClose} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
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
        {fields[kind].map(({ key, label }) => (
          <TextField
            key={key}
            label={label}
            {...(hints[key] ? {} : { list: listId })}
            value={mapping[key]}
            helper={hints[key] ?? (mapping[key] ? (sample(mapping[key]) ?? "Not in the messages seen so far") : undefined)}
            onChange={(e) => onChange({ ...mapping, [key]: e.target.value })}
          />
        ))}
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
    </section>
  );
}
