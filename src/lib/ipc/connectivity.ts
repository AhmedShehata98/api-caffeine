import { invoke } from "@tauri-apps/api/core";

/** True when Rust reaches the internet (a 204 from the probe URL). Never throws. */
export async function checkInternet(): Promise<boolean> {
  try {
    return await invoke<boolean>("check_internet");
  } catch {
    return false;
  }
}

const SUPABASE_TIMEOUT_MS = 5000;

/**
 * True when the Supabase project answers. Any reply below 500 counts (the health
 * route can answer 401 without a session); a network error, timeout or 5xx does not.
 * Never throws.
 */
export async function checkSupabase(url: string, anonKey: string): Promise<boolean> {
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/health`, {
      headers: { apikey: anonKey },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    return response.status < 500;
  } catch {
    return false;
  }
}
