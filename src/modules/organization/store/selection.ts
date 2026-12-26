import { create } from "zustand";

import { getLastSelection, setLastSelection } from "../../../lib/ipc/selection";

interface OrganizationSelection {
  selectedId: string | null;
  /** The remembered id has been read from the device. */
  ready: boolean;
  load: () => Promise<void>;
  select: (id: string | null) => Promise<void>;
}

/** The organization the user chose (`last_org_id`). The current one falls back to the first. */
export const useOrganizationSelection = create<OrganizationSelection>((set) => ({
  selectedId: null,
  ready: false,
  async load() {
    const last = await getLastSelection();
    set((state) => ({ selectedId: state.ready ? state.selectedId : last.organizationId, ready: true }));
  },
  async select(id) {
    set({ selectedId: id, ready: true });
    await setLastSelection("organization", id);
  },
}));
