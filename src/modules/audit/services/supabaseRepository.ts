import type { SupabaseClient } from "@supabase/supabase-js";

import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { isRow, optString, reqString, rowsOf, type Row } from "../../../lib/supabase/rows";
import type { AuditEntry, AuditFilter } from "./models";
import type { AuditRepository } from "./repository";

function toEntry(row: Row): AuditEntry {
  return {
    id: reqString(row, "id"),
    organizationId: reqString(row, "organization_id"),
    projectId: optString(row, "project_id"),
    actorId: optString(row, "actor_id"),
    action: reqString(row, "action"),
    entityType: reqString(row, "entity_type"),
    entityId: optString(row, "entity_id"),
    metadata: isRow(row.metadata) ? row.metadata : {},
    createdAt: reqString(row, "created_at"),
  };
}

export class SupabaseAuditRepository implements AuditRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(filter: AuditFilter, options: { before?: Date | null; limit?: number } = {}): Promise<Result<AuditEntry[]>> {
    return guard(async () => {
      let query = this.client.from("audit_logs").select().eq("organization_id", filter.organizationId);
      if (filter.projectId) query = query.eq("project_id", filter.projectId);
      if (filter.actorId) query = query.eq("actor_id", filter.actorId);
      if (filter.entityType) query = query.eq("entity_type", filter.entityType);
      if (filter.action) query = query.eq("action", filter.action);
      if (filter.from) query = query.gte("created_at", filter.from.toISOString());
      const upper = options.before ?? filter.to;
      if (upper) query = query.lt("created_at", upper.toISOString());
      return rowsOf(must(await query.order("created_at", { ascending: false }).limit(options.limit ?? 50))).map(toEntry);
    });
  }
}
