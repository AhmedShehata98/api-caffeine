import type { SupabaseClient } from "@supabase/supabase-js";

import { conflictFailure, storageFailure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { firstRow, rowsOf } from "../../../lib/supabase/rows";
import { toRow, toSavedRequest, type HttpRequestDraft, type SavedRequest } from "./models";
import type { SavedRequestRepository } from "./repository";

export class SupabaseSavedRequestRepository implements SavedRequestRepository {
  constructor(private readonly client: SupabaseClient) {}

  listByCollections(collectionIds: string[], requestId?: string): Promise<Result<SavedRequest[]>> {
    return guard(async () => {
      let query = this.client.from("requests").select().in("collection_id", collectionIds);
      if (requestId !== undefined) query = query.eq("id", requestId);
      return rowsOf(must(await query.order("position").order("created_at"))).map(toSavedRequest);
    });
  }

  create(input: {
    collectionId: string;
    name: string;
    position: number;
    draft: HttpRequestDraft;
  }): Promise<Result<SavedRequest>> {
    return guard(async () =>
      toSavedRequest(
        firstRow(
          must(
            await this.client
              .from("requests")
              .insert({
                collection_id: input.collectionId,
                name: input.name,
                position: input.position,
                ...toRow(input.draft),
              })
              .select()
              .single(),
          ),
        ),
      ),
    );
  }

  update(
    id: string,
    input: { name: string; draft: HttpRequestDraft; expectedVersion?: number },
  ): Promise<Result<SavedRequest>> {
    return guard(async () => {
      let query = this.client
        .from("requests")
        .update({ name: input.name, ...toRow(input.draft) })
        .eq("id", id);
      if (input.expectedVersion !== undefined) query = query.eq("version", input.expectedVersion);
      const row = rowsOf(must(await query.select()))[0];
      if (!row) throw input.expectedVersion === undefined ? storageFailure("Request not found.") : conflictFailure();
      return toSavedRequest(row);
    });
  }

  rename(id: string, name: string): Promise<Result<SavedRequest>> {
    return guard(async () =>
      toSavedRequest(firstRow(must(await this.client.from("requests").update({ name }).eq("id", id).select().single()))),
    );
  }

  delete(id: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("requests").delete().eq("id", id));
    });
  }
}
