import { useEffect, useState } from "react";

import { filledButtonClass } from "../../../../components/buttons";
import { errorTextClass, textAreaClass } from "../../../../components/forms";
import { isCurl, readAddress, type ReadAddress } from "../../services/address";
import { protocolLabels, type StreamProtocol } from "../../services/models";

/** One field for an address or a cURL command. Says what it read; opening does not connect. */
export function AddressField({ protocol, onOpen }: { protocol: StreamProtocol; onOpen: (read: ReadAddress) => void }) {
  const [text, setText] = useState("");
  const [read, setRead] = useState<{ text: string; value: ReadAddress | null; error: string | null } | null>(null);

  useEffect(() => {
    if (text.trim() === "") return undefined;
    let stale = false;
    void readAddress(text, protocol).then((result) => {
      if (stale) return;
      setRead({ text, value: result.ok ? result.value : null, error: result.ok ? null : result.failure.message });
    });
    return () => {
      stale = true;
    };
  }, [text, protocol]);

  // A result for an earlier text says nothing about this one.
  const current = read?.text === text ? read : null;
  const value = current?.value ?? null;
  const submit = () => {
    if (value) onOpen(value);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex w-full flex-col gap-2"
    >
      <div className="flex items-start gap-2">
        <textarea
          aria-label="Address or cURL command"
          placeholder="Paste an address or a cURL command"
          spellCheck={false}
          rows={isCurl(text) ? 5 : 1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          className={`min-w-0 flex-1 resize-none font-mono text-sm ${textAreaClass}`}
        />
        <button type="submit" className={filledButtonClass} disabled={!value}>
          Open
        </button>
      </div>
      <div aria-live="polite" className="min-h-5 text-xs text-on-surface-variant">
        {current?.error ? <p className={errorTextClass}>{current.error}</p> : null}
        {value ? (
          <p>
            {value.summary}
            {value.protocol === protocol ? "" : ` · opens under ${protocolLabels[value.protocol]}`}
          </p>
        ) : null}
        {value && value.skipped.length > 0 ? <p className="text-status-4xx">Left out: {value.skipped.join("; ")}</p> : null}
      </div>
    </form>
  );
}
