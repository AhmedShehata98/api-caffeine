import { create } from "zustand";

import type { Failure } from "../ipc/result";

interface Toast {
  id: number;
  message: string;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  show: (message) => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, message }] }));
    setTimeout(() => get().dismiss(id), 4000);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const showFailure = (failure: Failure) => useToasts.getState().show(failure.message);

/** Floating messages, bottom centre, announced to screen readers. */
export function ToastHost() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-10 z-50 flex flex-col items-center gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto w-[480px] max-w-[90vw] rounded-card bg-surface-highest px-4 py-3 text-sm text-on-surface shadow-lg"
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}
