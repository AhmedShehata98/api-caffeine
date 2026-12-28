import { create } from "zustand";

interface State {
  /** How often Rust said a server's monitor has something new. */
  ticks: Record<string, number>;
  bump: (serverId: string) => void;
}

/** The monitor lists refetch when their server's count changes. */
export const useMonitorTicks = create<State>((set) => ({
  ticks: {},
  bump: (serverId) => set((s) => ({ ticks: { ...s.ticks, [serverId]: (s.ticks[serverId] ?? 0) + 1 } })),
}));
