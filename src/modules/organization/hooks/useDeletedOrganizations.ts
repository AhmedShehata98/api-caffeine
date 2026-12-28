import { useQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getOrganizationRepository } from "../services/instance";
import type { Organization } from "../services/models";
import { organizationKeys } from "../services/cache";

export function useDeletedOrganizations() {
  return useQuery<Organization[]>({
    queryKey: organizationKeys.deleted,
    queryFn: () => unwrap(getOrganizationRepository().listDeleted()),
  });
}
