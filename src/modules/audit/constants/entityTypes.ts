import { streamingEnabled } from "../../../lib/features";

export const auditEntityTypes = [
  "organization",
  "project",
  "team",
  "collection",
  "request",
  "pipeline",
  "mcp_server",
  ...(streamingEnabled ? ["stream_connection"] : []),
  "project_team",
  "project_member",
  "organization_member",
  "team_member",
  "invitation",
];
