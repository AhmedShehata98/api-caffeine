import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { outlinedButtonClass } from "./buttons";
import { CircularProgress } from "./Progress";

/** Shown while the content of a panel or screen loads. */
export function LoadingView({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-6 text-sm text-on-surface-variant">
      <CircularProgress label={label} />
      <span aria-hidden="true">{label}</span>
    </div>
  );
}

/** Shown when the content could not load, with a way to try again. */
export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-6 text-center text-sm">
      <p role="alert" className="text-error">
        {message}
      </p>
      {onRetry ? (
        <button type="button" className={outlinedButtonClass} onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  );
}

/** Shown when there is nothing yet: what belongs here and, when there is one, the first step. */
export function EmptyView({ icon: Icon, message, children }: { icon?: LucideIcon; message: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-on-surface-variant">
      {Icon ? <Icon size={32} aria-hidden /> : null}
      <p className="max-w-sm">{message}</p>
      {children}
    </div>
  );
}
