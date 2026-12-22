import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { createAuthStorage, type AsyncStorage } from "../ipc/authStorage";

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

/** Build-time values (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`); only the anon key ever ships. */
export function readSupabaseConfig(env: Record<string, unknown> = import.meta.env): SupabaseConfig | null {
  const url = env.VITE_SUPABASE_URL;
  const anonKey = env.VITE_SUPABASE_ANON_KEY;
  return typeof url === "string" && url !== "" && typeof anonKey === "string" && anonKey !== ""
    ? { url, anonKey }
    : null;
}

/** Where Supabase sends the browser back after GitHub. Listed in the project's redirect URLs. */
export const authRedirectUrl = "api-caffeine://auth-callback";

export function createSupabase(config: SupabaseConfig, storage: AsyncStorage): SupabaseClient {
  return createClient(config.url, config.anonKey, {
    auth: {
      storage,
      persistSession: true,
      autoRefreshToken: true,
      // There is no address bar: the browser returns through a deep link instead.
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });
}

let shared: SupabaseClient | undefined;

/** The app's client. Throws if the build has no Supabase values; the shell checks first. */
export function getSupabase(): SupabaseClient {
  if (shared) return shared;
  const config = readSupabaseConfig();
  if (!config) throw new Error("Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.");
  shared = createSupabase(config, createAuthStorage());
  return shared;
}
