import { ArrowUp, Square } from "lucide-react";
import type { Ref } from "react";

import { Tooltip } from "../../../../components/Tooltip";

interface Props {
  text: string;
  answering: boolean;
  /** Why nothing can be sent yet, or `null`. */
  blocked: string | null;
  onText: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  ref?: Ref<HTMLTextAreaElement>;
}

const actionClass =
  "state-layer flex size-14 shrink-0 items-center justify-center bg-primary text-on-primary [--state-color:var(--c-scrim)] transition-[border-radius,background-color] duration-300 disabled:bg-on-surface/12 disabled:text-on-surface/38 motion-reduce:transition-none";

/** The floating toolbar the question is written in. Send is the screen's one main action. */
export function Composer({ text, answering, blocked, onText, onSend, onStop, ref }: Props) {
  const empty = text.trim() === "";
  const label = answering ? "Stop (Esc)" : (blocked ?? "Send (Enter)");
  return (
    <div className="mx-auto w-full max-w-[72ch] shrink-0 px-4 pb-4">
      <div className="flex items-end gap-2 rounded-[1.75rem] border border-input-border bg-stream-raise p-2 pl-5 shadow-level-2 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-primary">
        <textarea
          ref={ref}
          aria-label="Message"
          rows={1}
          className="field-sizing-content max-h-48 min-h-14 min-w-0 flex-1 resize-none bg-transparent py-4 text-base outline-none placeholder:text-on-surface-variant"
          placeholder={blocked ?? "Ask something…"}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(event) => {
            // Enter also accepts what an input method is composing.
            if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!answering && !empty && blocked === null) onSend();
          }}
        />
        <Tooltip text={label}>
          <button
            type="button"
            aria-label={answering ? "Stop" : "Send"}
            className={`${actionClass} ${answering ? "rounded-2xl" : "rounded-[1.75rem]"}`}
            disabled={!answering && (empty || blocked !== null)}
            onClick={answering ? onStop : onSend}
          >
            {answering ? <Square size={20} aria-hidden fill="currentColor" /> : <ArrowUp size={24} aria-hidden />}
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
