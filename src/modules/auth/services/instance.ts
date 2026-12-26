import { useStore } from "zustand";

import { openExternal } from "../../../lib/ipc/links";
import { getSupabase } from "../../../lib/supabase/client";
import type { AuthUser } from "./models";
import { SupabaseAuthRepository, type AuthRepository } from "./repository";
import { createSessionStore, type SessionStore, type UseSessionStore } from "../store/session";

let repository: AuthRepository | undefined;
let store: UseSessionStore | undefined;

/** The app-wide repository, built on first use so tests and the config check never need Supabase. */
export function getAuthRepository(): AuthRepository {
  repository ??= new SupabaseAuthRepository(getSupabase(), {
    async openBrowser(url) {
      return (await openExternal(url)).ok;
    },
  });
  return repository;
}

export function getSessionStore(): UseSessionStore {
  store ??= createSessionStore(getAuthRepository());
  return store;
}

export function useSessionStore<T>(selector: (state: SessionStore) => T): T {
  return useStore(getSessionStore(), selector);
}

/** The signed-in user, or null (signed out, loading or failed). */
export function useSession(): AuthUser | null {
  return useSessionStore((s) => s.session.user);
}

/** Tests replace the repository (and drop any store built on the old one). */
export function setAuthRepositoryForTests(next: AuthRepository | undefined): void {
  repository = next;
  store = undefined;
}
