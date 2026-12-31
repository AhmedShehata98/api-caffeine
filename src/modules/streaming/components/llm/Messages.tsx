import { ChevronsDown, Pencil } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

import { smallFilledButtonClass } from "../../../../components/buttons";
import { IconButton } from "../../../../components/IconButton";
import type { LlmMessage } from "../../../../lib/ipc/llm";
import type { StreamProblem } from "../../../../lib/ipc/stream";
import { noteFor, type AnswerAction } from "../../services/llm/answerNote";
import { AnswerFooter } from "./AnswerFooter";
import { AnswerMessage } from "./AnswerMessage";
import { Thumbnail } from "./Thumbnail";

interface Props {
  connectionId: string;
  chatId: string;
  messages: LlmMessage[];
  /** The id of the answer being written. */
  answering: string | null;
  problem: StreamProblem | null;
  /** The name of a server on this computer, to ask whether it runs. */
  local: string | null;
  onRetry: () => void;
  onEdit: () => void;
  onAction: (action: AnswerAction) => void;
}

/** The chat. It follows the newest text until the reader scrolls up. */
export function Messages({ connectionId, chatId, messages, answering, problem, local, onRetry, onEdit, onAction }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [plain, setPlain] = useState(false);
  const [following, setFollowing] = useState(true);
  const list = useRef<HTMLOListElement>(null);
  // Watches the size, not the messages: Markdown and images are laid out later than they arrive.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!following || !element) return undefined;
    const toEnd = () => (element.scrollTop = element.scrollHeight);
    toEnd();
    if (typeof ResizeObserver === "undefined" || !list.current) return undefined;
    const observer = new ResizeObserver(toEnd);
    observer.observe(list.current);
    observer.observe(element);
    return () => observer.disconnect();
  }, [following]);

  // A new question is always shown.
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  const asked = messages[lastUser]?.id;
  const [seen, setSeen] = useState(asked);
  if (seen !== asked) {
    setSeen(asked);
    setFollowing(true);
  }

  return (
    <div className="relative h-full min-h-0">
      <div
        ref={scroller}
        className="h-full overflow-y-auto"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          setFollowing(scrollHeight - scrollTop - clientHeight < 40);
        }}
      >
        <ol ref={list} aria-label="Chat" className="mx-auto flex w-full max-w-[66ch] flex-col gap-4 px-5 pt-5 pb-3">
          {messages.map((message, index) => (
            <li key={message.id} className="flex flex-col">
              {message.role === "user" ? (
                <div className="group flex items-start justify-end gap-1">
                  {index === lastUser && answering === null ? (
                    <IconButton
                      icon={Pencil}
                      label="Edit this question"
                      tooltip="Edit"
                      size="dense"
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                      onClick={onEdit}
                    />
                  ) : null}
                  <div className="flex max-w-[85%] flex-col items-end gap-1">
                    {message.images.map((image) => (
                      <Thumbnail key={image.id} connectionId={connectionId} chatId={chatId} image={image} />
                    ))}
                    {message.text === "" ? null : (
                      <p className="rounded-3xl rounded-tr-md bg-secondary-container px-4 py-2.5 text-base whitespace-pre-wrap text-on-secondary-container wrap-break-word">
                        <span className="sr-only">You: </span>
                        {message.text}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <AnswerMessage message={message} writing={message.id === answering} plain={plain} />
                  {message.id === answering || !message.answer ? null : (
                    <AnswerFooter
                      message={message}
                      note={noteFor(message.answer, index === messages.length - 1 ? problem : null, local)}
                      onRetry={index === messages.length - 1 && answering === null ? onRetry : null}
                      onAction={onAction}
                      plain={plain}
                      onPlain={setPlain}
                    />
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      </div>
      {following ? null : (
        <button
          type="button"
          className={`${smallFilledButtonClass} absolute bottom-2 left-1/2 -translate-x-1/2 shadow-level-2`}
          onClick={() => setFollowing(true)}
        >
          <ChevronsDown size={16} aria-hidden /> Jump to latest
        </button>
      )}
    </div>
  );
}
