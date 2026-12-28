import { create } from "zustand";

import { checkInternet, checkSupabase } from "../lib/ipc/connectivity";
import { readSupabaseConfig } from "../lib/supabase/client";

interface ConnectionState {
  networkOnline: boolean;
  /** `null` until Supabase has been checked (or when the build has no Supabase values). */
  supabaseUp: boolean | null;
  setNetworkOnline: (online: boolean) => void;
  setSupabaseUp: (up: boolean | null) => void;
}

/** Whether the internet and Supabase answer. Live state, never saved. */
export const useConnectionStore = create<ConnectionState>((set) => ({
  networkOnline: typeof navigator === "undefined" ? true : navigator.onLine,
  supabaseUp: null,
  setNetworkOnline: (online) => set({ networkOnline: online }),
  setSupabaseUp: (up) => set({ supabaseUp: up }),
}));

export type ConnectionStatus = "offline" | "online" | "ready";

/** Offline: no internet, or Supabase down. Ready: both work. Online: internet, Supabase not confirmed yet. */
export function connectionStatus(internet: boolean, supabase: boolean | null): ConnectionStatus {
  if (!internet || supabase === false) return "offline";
  return supabase === true ? "ready" : "online";
}

const NETWORK_RECHECK_MS = 30_000;

let recheckNow: () => Promise<void> = async () => {};

/** Asks again now whether the internet and Supabase answer (the "Try again" button). */
export function recheckConnection(): Promise<void> {
  return recheckNow();
}

/**
 * Keeps `networkOnline` true only when the internet really answers: the browser says
 * whether an interface is up, and Rust pings the probe URL to confirm. Returns the
 * function that stops it.
 */
export function watchNetworkStatus(): () => void {
  const { setNetworkOnline, setSupabaseUp } = useConnectionStore.getState();
  let stopped = false;
  const refresh = async () => {
    if (!navigator.onLine) return setNetworkOnline(false);
    const reachable = await checkInternet();
    // A slow ping must not overwrite an offline event that arrived meanwhile.
    if (stopped || !navigator.onLine) return;
    setNetworkOnline(reachable);
    const config = readSupabaseConfig();
    if (!reachable || !config) return setSupabaseUp(null);
    const up = await checkSupabase(config.url, config.anonKey);
    if (!stopped && navigator.onLine) setSupabaseUp(up);
  };
  const goOffline = () => setNetworkOnline(false);
  const goOnline = () => void refresh();
  recheckNow = refresh;
  void refresh();
  const timer = setInterval(goOnline, NETWORK_RECHECK_MS);
  window.addEventListener("online", goOnline);
  window.addEventListener("offline", goOffline);
  return () => {
    stopped = true;
    recheckNow = async () => {};
    clearInterval(timer);
    window.removeEventListener("online", goOnline);
    window.removeEventListener("offline", goOffline);
  };
}
