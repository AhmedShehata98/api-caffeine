import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { useSession } from "../../auth/auth";
import { getOrganizationRepository } from "../services/instance";
import type { OrganizationMembership } from "../services/models";
import { organizationKeys } from "../services/cache";

export function useOrganizations() {
  const user = useSession();
  return useQuery<OrganizationMembership[]>({
    queryKey: [...organizationKeys.all, user?.id ?? null],
    queryFn: () => unwrap(getOrganizationRepository().listMine()),
    enabled: user !== null,
  });
}
