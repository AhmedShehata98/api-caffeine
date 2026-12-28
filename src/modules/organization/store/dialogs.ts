import { create } from "zustand";

import type { Organization } from "../services/models";

export type OrganizationDialog =
  | { kind: "delete"; org: Organization }
  | { kind: "deleted" }
  | {
      kind: "invite";
      organizationId: string;
      projectId?: string;
      teamId?: string;
      title: string;
      /** Roles the link can grant; the first is the default. */
      roles: string[];
    }
  | { kind: "join"; initialLink?: string };

/** The one organization dialog that is open. Rendered by `OrganizationDialogHost`. */
export const useOrganizationDialogs = create<{
  open: OrganizationDialog | null;
  show: (dialog: OrganizationDialog) => void;
  close: () => void;
}>((set) => ({
  open: null,
  show: (open) => set({ open }),
  close: () => set({ open: null }),
}));

export const showInviteDialog = (input: Omit<Extract<OrganizationDialog, { kind: "invite" }>, "kind">) =>
  useOrganizationDialogs.getState().show({ kind: "invite", ...input });

export const showJoinDialog = (initialLink?: string) =>
  useOrganizationDialogs.getState().show(initialLink === undefined ? { kind: "join" } : { kind: "join", initialLink });
