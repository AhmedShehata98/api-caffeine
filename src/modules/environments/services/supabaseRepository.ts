import type { SupabaseClient } from "@supabase/supabase-js";

import { conflictFailure, storageFailure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import { guard, must } from "../../../lib/supabase/guard";
import { firstRow, reqString, rowsOf } from "../../../lib/supabase/rows";
import { toEnvironment, type Environment, type EnvironmentVariable } from "./models";
import type { EnvironmentRepository } from "./repository";

const select = "*, env_vars(*)";

export class SupabaseEnvironmentRepository implements EnvironmentRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(projectId: string): Promise<Result<Environment[]>> {
    return guard(async () =>
      rowsOf(
        must(await this.client.from("environments").select(select).eq("project_id", projectId).order("created_at")),
      ).map(toEnvironment),
    );
  }

  create(input: { projectId: string; name: string }): Promise<Result<Environment>> {
    return guard(async () =>
      toEnvironment(
        firstRow(
          must(
            await this.client
              .from("environments")
              .insert({ project_id: input.projectId, name: input.name })
              .select(select)
              .single(),
          ),
        ),
      ),
    );
  }

  rename(id: string, name: string, expectedVersion?: number) {
    return this.update(id, { name }, expectedVersion);
  }

  setProduction(id: string, isProduction: boolean, expectedVersion?: number) {
    return this.update(id, { is_production: isProduction }, expectedVersion);
  }

  private update(id: string, values: Record<string, unknown>, expectedVersion?: number): Promise<Result<Environment>> {
    return guard(async () => {
      let query = this.client.from("environments").update(values).eq("id", id);
      if (expectedVersion !== undefined) query = query.eq("version", expectedVersion);
      const row = rowsOf(must(await query.select(select)))[0];
      if (!row) throw expectedVersion === undefined ? storageFailure("Environment not found.") : conflictFailure();
      return toEnvironment(row);
    });
  }

  saveVariables(id: string, variables: EnvironmentVariable[]): Promise<Result<Environment>> {
    return guard(async () => {
      const row = (v: EnvironmentVariable, position: number) => ({
        environment_id: id,
        key: v.key,
        // Secrets never leave the device; the database rejects a value.
        value: v.secret ? "" : v.value,
        secret: v.secret,
        enabled: v.enabled,
        position,
      });
      const existing: Record<string, unknown>[] = [];
      const added: Record<string, unknown>[] = [];
      variables.forEach((v, i) => {
        if (v.id === null) added.push(row(v, i));
        else existing.push({ id: v.id, ...row(v, i) });
      });
      // Write first, delete last: a failure in between loses nothing.
      if (existing.length > 0) must(await this.client.from("env_vars").upsert(existing));
      const inserted =
        added.length === 0 ? [] : rowsOf(must(await this.client.from("env_vars").insert(added).select("id")));
      const keep = [
        ...variables.flatMap((v) => (v.id === null ? [] : [v.id])),
        ...inserted.map((r) => reqString(r, "id")),
      ];
      let remove = this.client.from("env_vars").delete().eq("environment_id", id);
      if (keep.length > 0) remove = remove.not("id", "in", `(${keep.join(",")})`);
      must(await remove);
      return toEnvironment(firstRow(must(await this.client.from("environments").select(select).eq("id", id).single())));
    });
  }

  delete(id: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("environments").delete().eq("id", id));
    });
  }
}
