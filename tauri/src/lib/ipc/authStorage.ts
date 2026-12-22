import { invoke } from "@tauri-apps/api/core";

/**
 * Where supabase-js keeps the session: the device secret store in Rust
 * (DPAPI on Windows), never `localStorage`. If the store fails, the session
 * lives in memory for this run so sign-in still works.
 */
export interface AsyncStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export function createAuthStorage(): AsyncStorage {
  const memory = new Map<string, string>();
  let warned = false;
  const degrade = (error: unknown) => {
    if (warned) return;
    warned = true;
    // Never log the key or value: only that the store is unavailable.
    console.error("Secure session storage is unavailable; keeping the session in memory.", error);
  };
  return {
    async getItem(key) {
      try {
        const value = await invoke<string | null>("auth_storage_get", { key });
        return value ?? memory.get(key) ?? null;
      } catch (error) {
        degrade(error);
        return memory.get(key) ?? null;
      }
    },
    async setItem(key, value) {
      memory.set(key, value);
      try {
        await invoke("auth_storage_set", { key, value });
      } catch (error) {
        degrade(error);
      }
    },
    async removeItem(key) {
      memory.delete(key);
      try {
        await invoke("auth_storage_remove", { key });
      } catch (error) {
        degrade(error);
      }
    },
  };
}
