import { create } from "zustand";

import { getLastSelection, setLastSelection } from "../../../lib/ipc/selection";

interface ProjectSelection {
  selectedId: string | null;
  ready: boolean;
  load: () => Promise<void>;
  select: (id: string | null) => Promise<void>;
}

/** The project the user chose (`last_project_id`). A missing one falls back to a default. */
export const useProjectSelection = create<ProjectSelection>((set) => ({
  selectedId: null,
  ready: false,
  async load() {
    const last = await getLastSelection();
    set((state) => ({ selectedId: state.ready ? state.selectedId : last.projectId, ready: true }));
  },
  async select(id) {
    set({ selectedId: id, ready: true });
    await setLastSelection("project", id);
  },
}));
