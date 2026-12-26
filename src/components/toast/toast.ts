import { create } from "zustand";

import type { Failure } from "../../lib/ipc/result";

export interface Toast {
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
