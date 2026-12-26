import type { SupabaseClient } from "@supabase/supabase-js";

import { conflictFailure, storageFailure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { firstRow, rowsOf } from "../../../lib/supabase/rows";
import { toCollection, type Collection } from "./models";
import type { CollectionRepository } from "./repository";

export class SupabaseCollectionRepository implements CollectionRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(projectId: string): Promise<Result<Collection[]>> {
    return guard(async () =>
      rowsOf(
        must(
          await this.client
            .from("collections")
            .select()
            .eq("project_id", projectId)
            .order("position")
            .order("created_at"),
        ),
      ).map(toCollection),
    );
  }

  create(input: { projectId: string; name: string; position: number }): Promise<Result<Collection>> {
    return guard(async () =>
      toCollection(
        firstRow(
          must(
            await this.client
              .from("collections")
              .insert({ project_id: input.projectId, name: input.name, position: input.position })
              .select()
              .single(),
          ),
        ),
      ),
    );
  }

  rename(id: string, name: string, expectedVersion?: number): Promise<Result<Collection>> {
    return guard(async () => {
      let query = this.client.from("collections").update({ name }).eq("id", id);
      if (expectedVersion !== undefined) query = query.eq("version", expectedVersion);
      const rows = rowsOf(must(await query.select()));
      const row = rows[0];
      if (!row) throw expectedVersion === undefined ? storageFailure("Collection not found.") : conflictFailure();
      return toCollection(row);
    });
  }

  delete(id: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("collections").delete().eq("id", id));
    });
  }

  duplicate(id: string, newName: string): Promise<Result<Collection>> {
    return guard(async () =>
      toCollection(
        firstRow(must(await this.client.rpc("duplicate_collection", { source_id: id, new_name: newName }))),
      ),
    );
  }
}
