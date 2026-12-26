import { X } from "lucide-react";

import { IconButton } from "./IconButton";

export type NoticeTone = "info" | "warning" | "danger";

const tones: Record<NoticeTone, string> = {
  info: "bg-primary-container text-on-primary-container",
  warning: "bg-status-4xx/20 text-on-surface",
  danger: "bg-error-container text-on-error-container",
};

interface Props {
  message: string;
  tone?: NoticeTone;
  onDismiss?: () => void;
  /** A button after the message, e.g. "Open Environments". */
  actionLabel?: string;
  onAction?: () => void;
}

/** A short message in a tinted box. `role="alert"` for errors so screen readers announce them. */
export function NoticeBanner({ message, tone = "info", onDismiss, actionLabel, onAction }: Props) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-card px-3 py-2 text-sm ${tones[tone]}`}
    >
      <span className="min-w-0 flex-1">{message}</span>
      {actionLabel && onAction ? (
        <button type="button" onClick={onAction} className="state-layer -my-1 h-7 shrink-0 rounded-tag px-2 text-label-l underline">
          {actionLabel}
        </button>
      ) : null}
      {onDismiss ? (
        <IconButton icon={X} label="Dismiss" tooltip={null} size="dense" onClick={onDismiss} className="-my-1.5 text-inherit" />
      ) : null}
    </div>
  );
}
