import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { SupabasePipelineRepository } from "./supabaseRepository";

/** A real client whose server answers with these rows. */
const repository = (rows: unknown[]) =>
  new SupabasePipelineRepository(
    createClient("http://db.test", "key", {
      global: { fetch: async () => new Response(JSON.stringify(rows), { headers: { "content-type": "application/json" } }) },
    }),
  );

describe("deleting a pipeline", () => {
  it("succeeds when the row was removed", async () => {
    expect((await repository([{ id: "p1" }]).delete("project", "p1")).ok).toBe(true);
  });

  it("fails when row-level security skipped the row", async () => {
    expect(await repository([]).delete("project", "p1")).toEqual({
      ok: false,
      failure: { kind: "storage", message: "Pipeline was not deleted. It is no longer accessible." },
    });
  });
});
