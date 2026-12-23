import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";

import type { Failure } from "../ipc/result";
import { IconButton } from "./IconButton";

interface Toast {
  id: number;
  message: string;
  /** Errors stay until the user closes them; the rest leave by themselves. */
  isError: boolean;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, options?: { isError?: boolean }) => void;
  dismiss: (id: number) => void;
}

const visibleMs = 4000;
let nextId = 1;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  show: (message, { isError = false } = {}) => {
    const toast = { id: nextId++, message, isError };
    // The same text again replaces the old one, and only an unread error waits behind a new message.
    set((s) => ({ toasts: [...s.toasts.filter((t) => t.isError && t.message !== message), toast] }));
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const showFailure = (failure: Failure) => useToasts.getState().show(failure.message, { isError: true });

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
