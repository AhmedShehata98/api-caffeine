import { create } from "zustand";

/** What was last opened, so the section returns to it. Memory only. */
export const useStreamView = create<{ lastId: string | null }>(() => ({ lastId: null }));
