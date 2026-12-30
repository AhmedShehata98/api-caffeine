import { Bookmark } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { filledButtonClass } from "../../../../components/buttons";
import { Checkbox } from "../../../../components/Checkbox";
import { errorTextClass, fieldClass, textAreaClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import { menuContentClass, menuItemClass } from "../../../../components/menu";
import { SegmentedControl } from "../../../../components/SegmentedControl";
import { sendMessage } from "../../services/connect";
import { defaultEvent, messageFormats, type MessageFormat, type SavedMessage } from "../../services/models";
import { toEventPayload, toMessagePayload, toPayload } from "../../services/payload";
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
  /** Sends events by name, with JSON arguments. */
  socketIo: boolean;
}

const empty: Composer = { text: "", format: "text" };

/** Writes a message and sends it, or sends a saved one. What is written stays, to send again. */
export function SendBar({ connectionId, people, messages, socketIo }: Props) {
  const { text, format, participant = 0, event = defaultEvent, ack = false } = useStreamView((s) => s.composers[connectionId] ?? empty);
  // The list may have shrunk since the choice was made.
  const sender = participant < people.length ? participant : 0;
  const live = people[sender]?.live ?? false;
  const [error, setError] = useState<string | null>(null);

  const change = (next: Partial<Composer>) => {
    setError(null);
    useStreamView.setState((s) => ({
      composers: { ...s.composers, [connectionId]: { text, format, participant, event, ack, ...next } },
    }));
  };

  const send = async (saved?: SavedMessage) => {
    if (!live) return;
    const payload = saved
      ? toMessagePayload(saved, socketIo)
      : socketIo
        ? toEventPayload(event, text, ack)
        : toPayload(format, text);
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
        {socketIo ? (
          <div className="w-32 shrink-0">
            <input
              aria-label="Event"
              value={event}
              spellCheck={false}
              placeholder="Event name"
              onChange={(e) => change({ event: e.target.value })}
              className={`${fieldClass} font-mono`}
            />
          </div>
        ) : (
          <SegmentedControl label="Message format" value={format} options={messageFormats} onChange={(next) => change({ format: next })} />
        )}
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
                  onSelect={() => void send(m)}
                >
                  <span className="max-w-80 truncate">Send {m.name}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {/* One line until more is written, so the messages above keep their room. */}
        <textarea
          aria-label={socketIo ? "Arguments" : "Message"}
          aria-invalid={error ? true : undefined}
          rows={1}
          spellCheck={false}
          value={text}
          placeholder={live ? (socketIo ? 'Example: {"text":"hello"}, 2' : placeholders[format]) : "Connect to send"}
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
        {socketIo ? (
          <label className="flex h-10 shrink-0 items-center gap-2 text-sm whitespace-nowrap" title="Ask for an acknowledgement">
            <Checkbox aria-label="Ask for an acknowledgement" checked={ack} onChange={(e) => change({ ack: e.target.checked })} />
            Ask for ack
          </label>
        ) : null}
        <button type="submit" title="Send (Ctrl+Enter)" className={filledButtonClass} disabled={!live}>
          Send
        </button>
      </div>
    </form>
  );
}
