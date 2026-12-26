import { openExternal } from "../../../lib/ipc/links";
import { getSupabase } from "../../../lib/supabase/client";
import type { AuthRepository } from "./repository";
import { SupabaseAuthRepository } from "./supabaseRepository";
import { createSessionStore, type UseSessionStore } from "../store/session";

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

/** Tests replace the repository (and drop any store built on the old one). */
export function setAuthRepositoryForTests(next: AuthRepository | undefined): void {
  repository = next;
  store = undefined;
}
