import type { AuditEntry } from "./models";

export const auditEntityTypes = [
  "organization",
  "project",
  "team",
  "collection",
  "request",
  "pipeline",
  "mcp_server",
  "project_team",
  "project_member",
  "organization_member",
  "team_member",
  "invitation",
];

/** "Created project", "Updated team"... Unknown verbs fall back to the action words. */
export function describeAudit(entry: Pick<AuditEntry, "action" | "entityType">): string {
  const entity = entry.entityType.replaceAll("_", " ");
  const verb = entry.action.split(".").pop();
  switch (verb) {
    case "created":
    case "inserted":
      return `Created ${entity}`;
    case "updated":
      return `Updated ${entity}`;
    case "deleted":
      return `Deleted ${entity}`;
    default:
      return entry.action.replaceAll(".", " ").replaceAll("_", " ");
  }
}

/** Field names only: values never reach the audit log. */
export function changedFields(entry: Pick<AuditEntry, "metadata">): string[] {
  const fields = entry.metadata.fields ?? entry.metadata.changed_fields;
  return Array.isArray(fields) ? fields.map(String) : [];
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "just now", "5 min ago", "yesterday", then the date. Port of `relativeTime`. */
export function relativeTime(time: Date, now: Date = new Date()): string {
  const minutes = Math.trunc((now.getTime() - time.getTime()) / 60_000);
  const hours = Math.trunc(minutes / 60);
  const days = Math.trunc(hours / 24);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (hours < 24) return `${hours} h ago`;
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}
