import { Bookmark } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { filledButtonClass } from "../../../../components/buttons";
import { errorTextClass, fieldClass, textAreaClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import { menuContentClass, menuItemClass } from "../../../../components/menu";
import { SegmentedControl } from "../../../../components/SegmentedControl";
import { sendMessage } from "../../services/connect";
import { messageFormats, type MessageFormat, type SavedMessage } from "../../services/models";
import { toPayload } from "../../services/payload";
import { useStreamView, type Composer } from "../../store/view";

const placeholders: Record<MessageFormat, string> = {
  text: "Example: hello",
  json: 'Example: {"type":"ping"}',
  base64: "Example: AP8H",
  hex: "Example: 00 ff 07",
};

interface Props {
  connectionId: string;
  /** Who can send: one, or several participants. */
  people: { name: string; live: boolean }[];
  messages: SavedMessage[];
}

const empty: Composer = { text: "", format: "text" };

/** Writes a message and sends it, or sends a saved one. What is written stays, to send again. */
export function SendBar({ connectionId, people, messages }: Props) {
  const { text, format, participant = 0 } = useStreamView((s) => s.composers[connectionId] ?? empty);
  // The list may have shrunk since the choice was made.
  const sender = participant < people.length ? participant : 0;
  const live = people[sender]?.live ?? false;
  const [error, setError] = useState<string | null>(null);

  const change = (next: Partial<Composer>) => {
    setError(null);
    useStreamView.setState((s) => ({
      composers: { ...s.composers, [connectionId]: { text, format, participant, ...next } },
    }));
  };

  const send = async (as: MessageFormat = format, message: string = text) => {
    if (!live) return;
    const payload = toPayload(as, message);
    if (!payload.ok) {
      setError(payload.failure.message);
      return;
    }
    const result = await sendMessage(connectionId, sender, payload.value);
    setError(result.ok ? null : result.failure.message);
  };

  return (
    <form
      aria-label="Send a message"
      className="flex flex-col gap-2 border-t border-outline-variant p-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {error ? (
        <p role="alert" className={`text-xs ${errorTextClass}`}>
          {error}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        {people.length > 1 ? (
          <div className="w-32 shrink-0">
          <select
            aria-label="Send as"
            value={sender}
            onChange={(e) => change({ participant: Number(e.target.value) })}
            className={fieldClass}
          >
            {people.map((person, i) => (
              // Told apart by place, as their sockets are.
              // oxlint-disable-next-line react/no-array-index-key
              <option key={i} value={i}>
                {person.name}
              </option>
            ))}
          </select>
          </div>
        ) : null}
        <SegmentedControl label="Message format" value={format} options={messageFormats} onChange={(next) => change({ format: next })} />
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton icon={Bookmark} label="Saved messages" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" side="top" sideOffset={4} className={menuContentClass}>
              {messages.length === 0 ? (
                <DropdownMenu.Label className="px-3 py-2 text-sm text-on-surface-variant">
                  No saved messages. Add them under Set up, Messages.
                </DropdownMenu.Label>
              ) : null}
              {messages.map((m) => (
                <DropdownMenu.Item
                  key={m.id}
                  disabled={!live}
                  className={menuItemClass}
                  onSelect={() => void send(m.format, m.text)}
                >
                  <span className="max-w-80 truncate">Send {m.name}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {/* One line until more is written, so the messages above keep their room. */}
        <textarea
          aria-label="Message"
          aria-invalid={error ? true : undefined}
          rows={1}
          spellCheck={false}
          value={text}
          placeholder={live ? placeholders[format] : "Connect to send"}
          onChange={(e) => change({ text: e.target.value })}
          onKeyDown={(e) => {
            if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "Enter") {
              // Here it sends; elsewhere on the screen it connects or disconnects.
              e.preventDefault();
              e.stopPropagation();
              void send();
            }
          }}
          className={`field-sizing-content max-h-32 min-w-0 flex-1 resize-none font-mono text-sm ${textAreaClass}`}
        />
        <button type="submit" title="Send (Ctrl+Enter)" className={filledButtonClass} disabled={!live}>
          Send
        </button>
      </div>
    </form>
  );
}
