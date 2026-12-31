import { CircleAlert, Copy, RemoveFormatting, RotateCcw, TriangleAlert } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import { copyText } from "../../../../components/copy";
import { IconButton } from "../../../../components/IconButton";
import type { LlmAnswerInfo, LlmMessage } from "../../../../lib/ipc/llm";
import type { AnswerAction, AnswerNote } from "../../services/llm/answerNote";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function figures({ firstTextMs, totalMs, usage }: LlmAnswerInfo): string {
  const parts: string[] = [];
  if (firstTextMs !== null) parts.push(`${seconds(firstTextMs)} to first text`);
  const output = usage?.output ?? null;
  const writing = totalMs !== null && firstTextMs !== null ? totalMs - firstTextMs : 0;
  // Too short a stretch gives a meaningless speed.
  if (output !== null && writing > 500) parts.push(`${Math.round((output * 1000) / writing)} tokens/s`);
  if (totalMs !== null) parts.push(seconds(totalMs));
  if (usage?.input != null) parts.push(`${usage.input} in`);
  if (output !== null) parts.push(`${output} out`);
  return parts.join(" · ");
}

const actionLabels: Record<AnswerAction, string> = {
  retry: "Retry",
  key: "Check the key",
  setup: "Open Set up",
  answerSettings: "Answer settings",
};

interface Props {
  message: LlmMessage;
  note: AnswerNote | null;
  /** Given on the last answer only. */
  onRetry: (() => void) | null;
  onAction: (action: AnswerAction) => void;
  plain: boolean;
  onPlain: (plain: boolean) => void;
}

/** Under a finished answer: what went wrong, the figures and what can be done. */
export function AnswerFooter({ message, note, onRetry, onAction, plain, onPlain }: Props) {
  const info = message.answer;
  // Only the last answer's question can be asked again.
  const action = note?.action === "retry" && onRetry === null ? null : (note?.action ?? null);
  const button = action ? (
    <button type="button" className={smallTextButtonClass} onClick={() => onAction(action)}>
      {actionLabels[action]}
    </button>
  ) : null;
  const Icon = note?.tone === "error" ? CircleAlert : TriangleAlert;

  return (
    <div className="flex flex-col gap-1">
      {note === null ? null : note.tone === "quiet" ? (
        <p className="flex items-center gap-1 text-sm text-on-surface-variant">
          {note.title}
          {button}
        </p>
      ) : (
        <div
          role="status"
          className={`flex items-start gap-3 rounded-2xl px-4 py-3 ${note.tone === "error" ? "bg-error-container text-on-error-container" : "bg-stream-raise"}`}
        >
          <Icon size={20} aria-hidden className={`mt-0.5 shrink-0 ${note.tone === "error" ? "" : "text-status-4xx"}`} />
          <div className="min-w-0 flex-1">
            <p className="text-title-s font-semibold">{note.title}</p>
            {note.detail ? <p className="text-sm wrap-break-word">{note.detail}</p> : null}
          </div>
          {button}
        </div>
      )}
      <div className="flex min-h-8 items-center gap-1 text-xs text-on-surface-variant">
        <span className="min-w-0 truncate tabular-nums">{info ? figures(info) : ""}</span>
        <span className="flex-1" />
        {message.text === "" ? null : (
          <>
            <IconButton
              icon={RemoveFormatting}
              label="Plain text"
              size="dense"
              aria-pressed={plain}
              className={plain ? "bg-secondary-container text-on-secondary-container" : ""}
              onClick={() => onPlain(!plain)}
            />
            <IconButton icon={Copy} label="Copy answer" tooltip="Copy" size="dense" onClick={() => void copyText(message.text, "Answer copied")} />
          </>
        )}
        {onRetry && action !== "retry" ? <IconButton icon={RotateCcw} label="Ask again" tooltip="Retry" size="dense" onClick={onRetry} /> : null}
      </div>
    </div>
  );
}
