import { queryClient } from "../../../lib/query";

export const organizationKeys = {
  all: ["organizations"] as const,
  deleted: ["organizations", "deleted"] as const,
  members: (organizationId: string) => ["organization", organizationId, "members"] as const,
};

export const refreshOrganizations = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: organizationKeys.all }),
    queryClient.invalidateQueries({ queryKey: organizationKeys.deleted }),
  ]);

export const refreshOrganizationMembers = (organizationId: string) =>
  queryClient.invalidateQueries({ queryKey: organizationKeys.members(organizationId) });
