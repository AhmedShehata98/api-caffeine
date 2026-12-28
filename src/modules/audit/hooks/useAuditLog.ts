import { useInfiniteQuery } from "@tanstack/react-query";

import { unwrap } from "../../../lib/query";
import { getAuditRepository } from "../services/instance";
import type { AuditFilter } from "../services/models";

const pageSize = 50;

/** The log, newest first. Each page starts after the last entry of the one before it; a new filter starts a new list. */
export function useAuditLog({ organizationId, projectId, entityType }: AuditFilter) {
  return useInfiniteQuery({
    queryKey: ["audit", organizationId, projectId ?? "", entityType ?? ""],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      unwrap(
        getAuditRepository().list(
          { organizationId, projectId, entityType },
          { before: pageParam === null ? null : new Date(pageParam), limit: pageSize },
        ),
      ),
    getNextPageParam: (last) => (last.length >= pageSize ? (last[last.length - 1]?.createdAt ?? null) : null),
  });
}
