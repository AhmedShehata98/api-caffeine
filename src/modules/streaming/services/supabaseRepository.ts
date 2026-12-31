import type { SupabaseClient } from "@supabase/supabase-js";

import { conflictFailure, storageFailure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { firstRow, rowsOf } from "../../../lib/supabase/rows";
import { toConnection, toRow, type ConnectionDraft, type StreamConnection } from "./models";
import type { NewConnection, StreamConnectionRepository } from "./repository";

const table = "stream_connections";

export class SupabaseStreamConnectionRepository implements StreamConnectionRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(projectId: string): Promise<Result<StreamConnection[]>> {
    return guard(async () =>
      rowsOf(
        must(await this.client.from(table).select().eq("project_id", projectId).order("created_at").order("id")),
      ).map(toConnection),
    );
  }

  create({ id, projectId, protocol, draft }: NewConnection): Promise<Result<StreamConnection>> {
    return guard(async () =>
      toConnection(
        firstRow(
          must(
            await this.client
              .from(table)
              .insert({ ...toRow(draft), id, project_id: projectId, protocol })
              .select()
              .single(),
          ),
        ),
      ),
    );
  }

  update(current: StreamConnection, draft: ConnectionDraft, expectedVersion?: number) {
    return this.change(current, toRow(draft), expectedVersion);
  }

  rename(current: StreamConnection, name: string) {
    return this.change(current, { name });
  }

  private change(
    current: StreamConnection,
    values: Record<string, unknown>,
    expectedVersion?: number,
  ): Promise<Result<StreamConnection>> {
    return guard(async () => {
      let query = this.client.from(table).update(values).eq("project_id", current.projectId).eq("id", current.id);
      if (expectedVersion !== undefined) query = query.eq("version", expectedVersion);
      const row = rowsOf(must(await query.select()))[0];
      if (!row) {
        throw expectedVersion === undefined ? storageFailure("Connection not found.") : conflictFailure();
      }
      return toConnection(row);
    });
  }

  delete(projectId: string, id: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from(table).delete().eq("project_id", projectId).eq("id", id));
    });
  }
}
