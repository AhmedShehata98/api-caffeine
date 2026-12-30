import { useState } from "react";

import { filledButtonClass } from "../../../../components/buttons";
import { errorTextClass, textAreaClass } from "../../../../components/forms";
import { SegmentedControl } from "../../../../components/SegmentedControl";
import { sendMessage } from "../../services/connect";
import { toPayload } from "../../services/payload";
import { useStreamView, type Composer, type SendFormat } from "../../store/view";

const formats: { value: SendFormat; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "json", label: "JSON" },
  { value: "base64", label: "Base64" },
  { value: "hex", label: "Hex" },
];

const placeholders: Record<SendFormat, string> = {
  text: "Example: hello",
  json: 'Example: {"type":"ping"}',
  base64: "Example: AP8H",
  hex: "Example: 00 ff 07",
};

const empty: Composer = { text: "", format: "text" };

/** Writes a message and sends it. What is written stays, to send again. */
export function SendBar({ connectionId, live }: { connectionId: string; live: boolean }) {
  const { text, format } = useStreamView((s) => s.composers[connectionId] ?? empty);
  const [error, setError] = useState<string | null>(null);

  const change = (next: Partial<Composer>) => {
    setError(null);
    useStreamView.setState((s) => ({ composers: { ...s.composers, [connectionId]: { text, format, ...next } } }));
  };

  const send = async () => {
    if (!live) return;
    const payload = toPayload(format, text);
    if (!payload.ok) {
      setError(payload.failure.message);
      return;
    }
    const result = await sendMessage(connectionId, payload.value);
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
        <SegmentedControl label="Message format" value={format} options={formats} onChange={(next) => change({ format: next })} />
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
