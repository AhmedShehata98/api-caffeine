import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { IconButton } from "../IconButton";
import { useToasts, type Toast } from "./toast";

const visibleMs = 4000;

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useToasts((s) => s.dismiss);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (toast.isError || held) return undefined;
    const timer = setTimeout(() => dismiss(toast.id), visibleMs);
    return () => clearTimeout(timer);
  }, [toast, held, dismiss]);
  return (
    <div
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="pointer-events-auto flex min-h-12 w-[480px] max-w-[90vw] animate-fade-in items-center gap-2 rounded-card bg-surface-highest py-1 pr-2 pl-4 text-sm text-on-surface shadow-level-3"
    >
      <span className="min-w-0 flex-1 py-2 break-words">{toast.message}</span>
      <IconButton icon={X} label="Dismiss message" tooltip={null} size="dense" onClick={() => dismiss(toast.id)} />
    </div>
  );
}

/** One floating message at a time, bottom centre, announced to screen readers. The newest is on show. */
export function ToastHost() {
  const toast = useToasts((s) => s.toasts.at(-1));
  return (
    <div
      role="status"
      aria-live="polite"
      data-toasts
      className="pointer-events-none fixed inset-x-0 bottom-10 z-60 flex flex-col items-center"
    >
      {toast ? <ToastItem key={toast.id} toast={toast} /> : null}
    </div>
  );
}
