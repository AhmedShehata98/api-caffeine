import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getOrganizationRepository } from "../services/instance";
import type { OrganizationMember } from "../services/models";
import { organizationKeys } from "../services/cache";

export function useOrganizationMembers(organizationId: string | undefined) {
  return useQuery<OrganizationMember[]>({
    queryKey: organizationKeys.members(organizationId ?? ""),
    queryFn: () => unwrap(getOrganizationRepository().members(organizationId ?? "")),
    enabled: organizationId !== undefined,
  });
}
