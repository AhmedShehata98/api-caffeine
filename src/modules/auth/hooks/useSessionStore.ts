import { useStore } from "zustand";

import { getSessionStore } from "../services/instance";
import type { SessionStore } from "../store/session";

export function useSessionStore<T>(selector: (state: SessionStore) => T): T {
  return useStore(getSessionStore(), selector);
}
