import { ChevronRight } from "lucide-react";
import { lazy, memo, Suspense, useDeferredValue, useId, useState } from "react";

import type { LlmMessage } from "../../../../lib/ipc/llm";
import { Loader } from "../Loader";

/** Loaded with the first answer: the parser is large and only chats need it. */
const Markdown = lazy(() => import("./Markdown"));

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

interface Props {
  message: LlmMessage;
  writing: boolean;
  /** As it came, without layout. */
  plain: boolean;
}

export const AnswerMessage = memo(function AnswerMessage({ message, writing, plain }: Props) {
  const reasoning = message.answer?.reasoning ?? "";
  // Laying out a long answer must not hold up typing.
  const text = useDeferredValue(message.text);
  const asIs = <p className="text-base leading-7 whitespace-pre-wrap wrap-break-word">{text}</p>;
  return (
    <div className="flex flex-col gap-2">
      {reasoning === "" ? null : <Reasoning text={reasoning} thinking={writing && message.text === ""} />}
      {message.text === "" ? (
        writing && reasoning === "" ? (
          <Waiting model={message.answer?.model ?? "the model"} />
        ) : null
      ) : (
        <>
          {plain ? (
            asIs
          ) : (
            <Suspense fallback={asIs}>
              <Markdown text={text} />
            </Suspense>
          )}
          {writing ? <span aria-hidden className="inline-block h-4.5 w-2 rounded-xs bg-primary motion-safe:animate-stream-caret" /> : null}
        </>
      )}
    </div>
  );
});
