import { useQuery } from "@tanstack/react-query";

import { queryClient, unwrap } from "../../../lib/query";
import { useSession } from "../../auth/auth";
import { getOrganizationRepository } from "./instance";
import type { Organization, OrganizationMember, OrganizationMembership } from "./models";
import { useOrganizationSelection } from "../store/selection";

export const organizationKeys = {
  all: ["organizations"] as const,
  deleted: ["organizations", "deleted"] as const,
  members: (organizationId: string) => ["organization", organizationId, "members"] as const,
};

export function useOrganizations() {
  const user = useSession();
  return useQuery<OrganizationMembership[]>({
    queryKey: [...organizationKeys.all, user?.id ?? null],
    queryFn: () => unwrap(getOrganizationRepository().listMine()),
    enabled: user !== null,
  });
}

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

export function useOrganizationMembers(organizationId: string | undefined) {
  return useQuery<OrganizationMember[]>({
    queryKey: organizationKeys.members(organizationId ?? ""),
    queryFn: () => unwrap(getOrganizationRepository().members(organizationId ?? "")),
    enabled: organizationId !== undefined,
  });
}

export function useDeletedOrganizations() {
  return useQuery<Organization[]>({
    queryKey: organizationKeys.deleted,
    queryFn: () => unwrap(getOrganizationRepository().listDeleted()),
  });
}

export const refreshOrganizations = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: organizationKeys.all }),
    queryClient.invalidateQueries({ queryKey: organizationKeys.deleted }),
  ]);

export const refreshOrganizationMembers = (organizationId: string) =>
  queryClient.invalidateQueries({ queryKey: organizationKeys.members(organizationId) });
