import { ChevronRight } from "lucide-react";
import { memo, useId, useState } from "react";

import type { LlmMessage } from "../../../../lib/ipc/llm";
import { Loader } from "../Loader";

/** Open while the model is still only thinking, unless the reader closed it. */
function Reasoning({ text, thinking }: { text: string; thinking: boolean }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? thinking;
  const id = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="state-layer -ml-2 inline-flex h-8 items-center gap-1 rounded-full pr-3 pl-1.5 text-label-l text-on-surface-variant"
        onClick={() => setChosen(!open)}
      >
        <ChevronRight size={18} aria-hidden className={`transition-transform ${open ? "rotate-90" : ""}`} />
        Reasoning
      </button>
      {open ? (
        <p id={id} className="mt-1 border-l-2 border-outline-variant pl-3 text-sm whitespace-pre-wrap text-on-surface-variant wrap-break-word">
          {text}
        </p>
      ) : null}
    </div>
  );
}

/** Before the first piece of the answer. */
function Waiting({ model }: { model: string }) {
  return (
    <p className="flex items-center gap-3 text-sm text-on-surface-variant">
      <Loader label={`Waiting for ${model}`} size={32} />
      Waiting for {model}
    </p>
  );
}

export const AnswerMessage = memo(function AnswerMessage({ message, writing }: { message: LlmMessage; writing: boolean }) {
  const reasoning = message.answer?.reasoning ?? "";
  return (
    <div className="flex flex-col gap-2">
      {reasoning === "" ? null : <Reasoning text={reasoning} thinking={writing && message.text === ""} />}
      {message.text === "" ? (
        writing && reasoning === "" ? (
          <Waiting model={message.answer?.model ?? "the model"} />
        ) : null
      ) : (
        <p className="text-base leading-7 whitespace-pre-wrap wrap-break-word">
          {message.text}
          {writing ? <span aria-hidden className="ml-0.5 inline-block h-4.5 w-2 rounded-xs bg-primary align-middle motion-safe:animate-stream-caret" /> : null}
        </p>
      )}
    </div>
  );
});
