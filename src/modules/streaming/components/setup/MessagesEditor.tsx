import { Plus, Trash2 } from "lucide-react";

import { textButtonClass } from "../../../../components/buttons";
import { Checkbox } from "../../../../components/Checkbox";
import { denseFieldClass, errorTextClass, selectClass, textAreaClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import { messageFormats, type SavedMessage } from "../../services/models";
import { toPayload } from "../../services/payload";

interface Props {
  messages: SavedMessage[];
  onChange: (change: (messages: SavedMessage[]) => SavedMessage[]) => void;
}

/** The messages kept with a connection, and which of them are sent on connect. */
export function MessagesEditor({ messages, onChange }: Props) {
  const patch = (id: string, change: Partial<SavedMessage>) =>
    onChange((list) => list.map((m) => (m.id === id ? { ...m, ...change } : m)));
  const add = () =>
    onChange((list) => [
      ...list,
      { id: crypto.randomUUID(), name: `Message ${list.length + 1}`, format: "text", text: "", onConnect: false },
    ]);

  return (
    <div className="flex flex-col gap-3 p-3">
      <p className="text-xs text-on-surface-variant">
        Saved with the connection and shared with the project. Write secrets as {"{{variables}}"}.
      </p>
      <ul className="flex flex-col gap-3">
        {messages.map((message, index) => {
          const label = message.name.trim() || `message ${index + 1}`;
          const payload = message.text === "" ? null : toPayload(message.format, message.text);
          return (
            <li key={message.id} className="flex flex-col gap-2 rounded-card border border-outline-variant p-2">
              <div className="flex items-center gap-2">
                <input
                  aria-label={`Name of ${label}`}
                  value={message.name}
                  onChange={(e) => patch(message.id, { name: e.target.value })}
                  className={`${denseFieldClass} min-w-0 flex-1`}
                />
                <select
                  aria-label={`Format of ${label}`}
                  value={message.format}
                  onChange={(e) => patch(message.id, { format: messageFormats.find((f) => f.value === e.target.value)?.value ?? "text" })}
                  className={`${selectClass} shrink-0`}
                >
                  {messageFormats.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <IconButton
                  icon={Trash2}
                  label={`Delete ${label}`}
                  size="dense"
                  onClick={() => onChange((list) => list.filter((m) => m.id !== message.id))}
                />
              </div>
              <textarea
                aria-label={`Text of ${label}`}
                aria-invalid={payload && !payload.ok ? true : undefined}
                rows={2}
                spellCheck={false}
                value={message.text}
                onChange={(e) => patch(message.id, { text: e.target.value })}
                className={`field-sizing-content max-h-48 resize-none font-mono text-sm ${textAreaClass}`}
              />
              {payload && !payload.ok ? <p className={errorTextClass}>{payload.failure.message}</p> : null}
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  aria-label={`Send ${label} on connect`}
                  checked={message.onConnect}
                  onChange={(e) => patch(message.id, { onConnect: e.target.checked })}
                />
                Send on connect
              </label>
            </li>
          );
        })}
      </ul>
      <button type="button" className={`${textButtonClass} self-start`} onClick={add}>
        <Plus size={18} aria-hidden /> Add message
      </button>
    </div>
  );
}
