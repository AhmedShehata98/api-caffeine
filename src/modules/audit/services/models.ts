export interface AuditEntry {
  id: string;
  organizationId: string;
  projectId: string | null;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AuditFilter {
  organizationId: string;
  projectId?: string | null;
  actorId?: string | null;
  entityType?: string | null;
  action?: string | null;
  from?: Date | null;
  to?: Date | null;
}
