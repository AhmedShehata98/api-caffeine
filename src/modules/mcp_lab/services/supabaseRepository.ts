import type { SupabaseClient } from "@supabase/supabase-js";

import type { McpServerDraft } from "../../../lib/ipc/mcp";
import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { firstRow, rowsOf } from "../../../lib/supabase/rows";
import { placeholders, toServer, type McpServer } from "./models";
import type { McpServerRepository } from "./repository";

/** Secret values are emptied here too, whatever the caller passes. */
function values(draft: McpServerDraft) {
  const { secretKeys, ...rest } = placeholders(draft);
  return { ...rest, secret_keys: secretKeys };
}

export class SupabaseMcpServerRepository implements McpServerRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(projectId: string): Promise<Result<McpServer[]>> {
    return guard(async () =>
      rowsOf(
        must(
          await this.client
            .from("mcp_servers")
            .select()
            .eq("project_id", projectId)
            .order("position", { nullsFirst: false })
            .order("created_at")
            .order("id"),
        ),
      ).map(toServer),
    );
  }

  create(projectId: string, draft: McpServerDraft): Promise<Result<McpServer>> {
    return guard(async () =>
      toServer(
        firstRow(
          must(
            await this.client
              .from("mcp_servers")
              .insert({ ...values(draft), project_id: projectId })
              .select()
              .single(),
          ),
        ),
      ),
    );
  }

  update(server: McpServer, draft: McpServerDraft): Promise<Result<McpServer>> {
    return guard(async () =>
      toServer(
        firstRow(
          must(
            await this.client
              .from("mcp_servers")
              .update(values(draft))
              .eq("project_id", server.projectId)
              .eq("id", server.id)
              .select()
              .single(),
          ),
        ),
      ),
    );
  }

  delete(projectId: string, id: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("mcp_servers").delete().eq("project_id", projectId).eq("id", id));
    });
  }
}
