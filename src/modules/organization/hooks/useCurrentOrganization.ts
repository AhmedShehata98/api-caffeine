import type { OrganizationMembership } from "../services/models";
import { useOrganizationSelection } from "../store/selection";
import { useOrganizations } from "./useOrganizations";

/** The chosen organization, else the first one. */
export function useCurrentOrganization(): {
  membership: OrganizationMembership | undefined;
  isPending: boolean;
  error: unknown;
  refetch: () => void;
} {
  const list = useOrganizations();
  const selectedId = useOrganizationSelection((s) => s.selectedId);
  const ready = useOrganizationSelection((s) => s.ready);
  const memberships = list.data;
  const membership = memberships?.find((m) => m.organization.id === selectedId) ?? memberships?.[0];
  const empty = memberships !== undefined && memberships.length === 0;
  return {
    membership,
    isPending: list.isPending || !ready,
    error: list.error ?? (empty ? new Error("No organization found.") : null),
    refetch: () => void list.refetch(),
  };
}
