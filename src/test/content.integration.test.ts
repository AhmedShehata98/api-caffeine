// @vitest-environment node
// Collections and environments against local Supabase seeded by `supabase db reset`:
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<from supabase status> npx vitest run content.integration
// dev@ edits the "Platform" project of "Dev Team"; dev2@ is a viewer there.
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { AsyncStorage } from "../lib/ipc/authStorage";
import { createSupabase } from "../lib/supabase/client";
import { FakeEnvironmentWorld } from "./fakeEnvironments";
import { SupabaseAuditRepository } from "../modules/audit/services/supabaseRepository";
import { SupabaseCollectionRepository } from "../modules/collections/services/supabaseRepository";
import { CollectionService } from "../modules/collections/services/service";
import { newVariable, type Environment } from "../modules/environments/services/models";
import { EnvironmentService } from "../modules/environments/services/service";
import { SupabaseEnvironmentRepository } from "../modules/environments/services/supabaseRepository";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const platformId = "55555555-5555-5555-5555-555555555555";
const devTeamId = "33333333-3333-3333-3333-333333333333";

function memoryStorage(): AsyncStorage {
  const data = new Map<string, string>();
  return {
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  };
}

async function signIn(email: string): Promise<SupabaseClient> {
  const client = createSupabase({ url: url!, anonKey: anonKey! }, memoryStorage());
  const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
  if (error) throw error;
  return client;
}

function value<T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T {
  if (!result.ok) throw new Error(`expected success: ${JSON.stringify(result.failure)}`);
  return result.value;
}

describe.skipIf(!url || !anonKey)("collections and environments against local Supabase", () => {
  it("orders, renames with versions, reports a stale rename as a conflict, duplicates and deletes", async () => {
    const dev = await signIn("dev@api-caffeine.local");
    const dev2 = await signIn("dev2@api-caffeine.local");
    const mine = new CollectionService(new SupabaseCollectionRepository(dev));
    const viewer = new CollectionService(new SupabaseCollectionRepository(dev2));
    const tag = `it-${Date.now()}`;

    const existing = value(await mine.list(platformId));
    const created = value(await mine.create({ projectId: platformId, name: `  ${tag}  `, existing }));
    expect(created.name).toBe(tag);
    expect(created.position).toBe(Math.max(-1, ...existing.map((c) => c.position)) + 1);

    // dev2 can read it but not change it.
    expect(value(await viewer.list(platformId)).some((c) => c.id === created.id)).toBe(true);
    const denied = await viewer.rename(created.id, "nope", created.version);
    expect(denied.ok).toBe(false);

    // Two copies of the same row: the second save is a conflict, as in the Flutter app.
    const first = value(await mine.rename(created.id, `${tag} a`, created.version));
    expect(first.version).toBe(created.version + 1);
    const stale = await mine.rename(created.id, `${tag} b`, created.version);
    expect(!stale.ok && stale.failure.kind).toBe("conflict");
    // Overwrite: without an expected version the write goes through.
    expect(value(await mine.rename(created.id, `${tag} b`)).name).toBe(`${tag} b`);

    const all = value(await mine.list(platformId));
    const copy = value(await mine.duplicate(first, all));
    expect(copy.name).toBe(`${tag} a copy`);
    expect(copy.id).not.toBe(first.id);

    for (const c of [created, copy]) value(await mine.delete(c.id));
    expect(value(await mine.list(platformId)).some((c) => c.id === created.id || c.id === copy.id)).toBe(false);
  }, 30_000);

  it("keeps secret values off the server and out of the audit log", async () => {
    const dev = await signIn("dev@api-caffeine.local");
    const device = new FakeEnvironmentWorld();
    const service = new EnvironmentService(new SupabaseEnvironmentRepository(dev), device.secrets);
    const tag = `it-env-${Date.now()}`;

    const created: Environment = value(await service.create({ projectId: platformId, name: tag }));
    const secret = `s3cret-${Date.now()}`;
    const saved = value(
      await service.saveVariables(created.id, [
        { ...newVariable(), key: "baseUrl", value: "http://localhost:9" },
        { ...newVariable(), key: "token", value: secret, secret: true },
      ]),
    );
    expect(saved.variables.map((v) => [v.key, v.value])).toEqual([
      ["baseUrl", "http://localhost:9"],
      ["token", secret],
    ]);
    expect(device.device.get(created.id)).toBe(JSON.stringify({ token: secret }));

    // What Supabase holds: a placeholder and the flag.
    const rows = await dev.from("env_vars").select().eq("environment_id", created.id);
    expect(rows.error).toBeNull();
    expect(JSON.stringify(rows.data)).not.toContain(secret);
    expect(rows.data?.find((r) => r.key === "token")).toMatchObject({ secret: true, value: "" });

    // A second device has no value for it.
    const other = new EnvironmentService(new SupabaseEnvironmentRepository(dev), new FakeEnvironmentWorld().secrets);
    const there = value(await other.list(platformId)).find((e) => e.id === created.id);
    expect(there?.variables.find((v) => v.key === "token")).toMatchObject({ value: "", missingOnDevice: true });

    // The audit log records the change, never the value.
    const log = value(await new SupabaseAuditRepository(dev).list({ organizationId: devTeamId, projectId: platformId }, { limit: 50 }));
    expect(JSON.stringify(log)).not.toContain(secret);

    // Renaming keeps the secret; a stale rename is a conflict; deleting clears the device.
    const renamed = value(await service.rename(created.id, `${tag} x`, created.version));
    expect(renamed.variables.find((v) => v.key === "token")?.value).toBe(secret);
    const stale = await service.rename(created.id, `${tag} y`, created.version);
    expect(!stale.ok && stale.failure.kind).toBe("conflict");
    value(await service.delete(created.id));
    expect(device.device.has(created.id)).toBe(false);
  }, 30_000);
});
