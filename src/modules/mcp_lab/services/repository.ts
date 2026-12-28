import type { Result } from "../../../lib/ipc/result";
import type { McpServerDraft } from "../../../lib/ipc/mcp";
import type { McpServer } from "./models";

/** Port of `McpServerRepository`. */
export interface McpServerRepository {
  list: (projectId: string) => Promise<Result<McpServer[]>>;
  create: (projectId: string, draft: McpServerDraft) => Promise<Result<McpServer>>;
  update: (server: McpServer, draft: McpServerDraft) => Promise<Result<McpServer>>;
  delete: (projectId: string, id: string) => Promise<Result<void>>;
}
