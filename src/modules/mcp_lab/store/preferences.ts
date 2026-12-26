import { create } from "zustand";

import { getMcpPreferences, setMcpPreferences, type McpLabPreferences } from "../../../lib/ipc/mcp";
import { ok, type Result } from "../../../lib/ipc/result";

/** The same values the Flutter app starts with. */
export const defaultLabPreferences: McpLabPreferences = {
  monitorPinned: false,
  confirmDestructiveTools: true,
  sidebarRatio: 0.25,
  rawToolEditor: false,
};

interface State {
  /** False until Rust has answered, so the layout does not jump. */
  loaded: boolean;
  prefs: McpLabPreferences;
  load: () => Promise<void>;
  /** Shows the change at once; puts the old value back when it cannot be saved. */
  update: (patch: Partial<McpLabPreferences>) => Promise<Result<void>>;
}

/** MCP Lab preferences, kept on this device by Rust. Port of `McpLabPreferencesNotifier`. */
export const useLabPreferences = create<State>((set, get) => ({
  loaded: false,
  prefs: defaultLabPreferences,

  async load() {
    const read = await getMcpPreferences();
    set({ loaded: true, ...(read.ok ? { prefs: read.value } : {}) });
  },

  async update(patch) {
    const before = get().prefs;
    set({ prefs: { ...before, ...patch } });
    const saved = await setMcpPreferences(patch);
    if (!saved.ok) {
      set({ prefs: before });
      return saved;
    }
    set({ prefs: saved.value });
    return ok(undefined);
  },
}));
