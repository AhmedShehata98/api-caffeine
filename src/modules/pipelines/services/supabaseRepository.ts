import type { SupabaseClient } from "@supabase/supabase-js";

import { storageFailure, validationFailure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { firstRow, rowsOf } from "../../../lib/supabase/rows";
import { toPipeline, type Pipeline } from "./models";
import type { PipelineRepository } from "./repository";

export class SupabasePipelineRepository implements PipelineRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(projectId: string, pipelineId?: string): Promise<Result<Pipeline[]>> {
    return guard(async () => {
      let query = this.client.from("pipelines").select().eq("project_id", projectId);
      if (pipelineId !== undefined) query = query.eq("id", pipelineId);
      return rowsOf(must(await query.order("created_at").order("id"))).map(toPipeline);
    });
  }

  create(input: { projectId: string; name: string; definition?: unknown }): Promise<Result<Pipeline>> {
    return guard(async () => {
      const row: Record<string, unknown> = { project_id: input.projectId, name: input.name };
      if (input.definition !== undefined) row["definition"] = input.definition;
      return toPipeline(firstRow(must(await this.client.from("pipelines").insert(row).select().single())));
    });
  }

  save({ pipeline, name, definition }: { pipeline: Pipeline; name: string; definition: unknown }): Promise<Result<Pipeline>> {
    return guard(async () => {
      if (pipeline.formatVersion !== 1) throw validationFailure("Unsupported pipeline format.");
      const rows = rowsOf(
        must(
          await this.client
            .from("pipelines")
            .update({ name, definition, version: pipeline.revision + 1 })
            .eq("project_id", pipeline.projectId)
            .eq("id", pipeline.id)
            .eq("version", pipeline.revision)
            .select(),
        ),
      );
      const row = rows[0];
      if (!row) throw storageFailure("Pipeline changed or is no longer accessible. Reload before saving.");
      return toPipeline(row);
    });
  }

  delete(projectId: string, id: string): Promise<Result<void>> {
    return guard(async () => {
      const deleted = await this.client.from("pipelines").delete().eq("project_id", projectId).eq("id", id).select("id");
      // Row-level security skips a row the user may not delete, without an error.
      if (rowsOf(must(deleted)).length === 0) throw storageFailure("Pipeline was not deleted. It is no longer accessible.");
    });
  }
}
