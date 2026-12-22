// @vitest-environment node
// Two signed-in clients on one project against local Supabase (seeded by `supabase db reset`):
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<from supabase status> npx vitest run projectRealtime
// dev@ edits "Platform"; dev2@ (a viewer there) must see the change and dev@ as online.
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { createSupabase } from "../supabase/client";
import { ProjectRealtime, type PresenceUser, type ProjectChange } from "./projectRealtime";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const platformId = "55555555-5555-5555-5555-555555555555";

async function signIn(email: string): Promise<SupabaseClient> {
  const data = new Map<string, string>();
  const client = createSupabase(
    { url: url!, anonKey: anonKey! },
    { getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v), removeItem: async (k) => void data.delete(k) },
  );
  const { error } = await client.auth.signInWithPassword({ email, password: "password123" });
  if (error) throw error;
  // Realtime must carry this user's token, or row level security hides every row.
  await client.realtime.setAuth();
  return client;
}

const self = (userId: string, name: string): PresenceUser => ({ userId, name, avatarUrl: null, item: null });

async function eventually<T>(read: () => T | undefined, ms = 10_000): Promise<T> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("timed out");
}

describe.skipIf(!url || !anonKey)("project realtime against local Supabase", () => {
  it("delivers changes and presence between two users", async () => {
    const dev = await signIn("dev@api-caffeine.local");
    const dev2 = await signIn("dev2@api-caffeine.local");
    const devLive = new ProjectRealtime(dev, platformId);
    const dev2Live = new ProjectRealtime(dev2, platformId);
    const seen: ProjectChange[] = [];
    let online: PresenceUser[] = [];
    dev2Live.onChange((c) => seen.push(c));
    dev2Live.onPresence((u) => (online = u));
    dev2Live.start(self("22222222-2222-2222-2222-222222222222", "Dev Two"));
    // Wait for dev2's own entry, then bring dev in.
    await eventually(() => (online.length > 0 ? true : undefined));
    devLive.start(self("11111111-1111-1111-1111-111111111111", "Dev One"));
    await eventually(() => (online.some((u) => u.name === "Dev One") ? true : undefined));
    expect(online.map((u) => u.name)).toEqual(["Dev One", "Dev Two"]);

    await devLive.setOpenItem("Get users");
    await eventually(() => (online.find((u) => u.name === "Dev One")?.item === "Get users" ? true : undefined));

    // Row subscriptions are confirmed by the server a moment after the channel joins.
    await new Promise((r) => setTimeout(r, 2000));
    const name = `rt-${Date.now()}`;
    const inserted = await dev.from("collections").insert({ project_id: platformId, name, position: 999 }).select().single();
    expect(inserted.error).toBeNull();
    const id = String(inserted.data?.id);
    const created = await eventually(() => seen.find((c) => c.id === id && c.type === "insert"));
    expect(created).toMatchObject({ table: "collections", record: { name } });

    await dev.from("collections").update({ name: `${name}-b` }).eq("id", id);
    const updated = await eventually(() => seen.find((c) => c.id === id && c.type === "update"));
    expect(updated.record).toMatchObject({ name: `${name}-b` });

    await dev.from("collections").delete().eq("id", id);
    const deleted = await eventually(() => seen.find((c) => c.id === id && c.type === "delete"));
    expect(deleted.record).toEqual({});

    await devLive.dispose();
    await eventually(() => (online.length === 1 ? true : undefined));
    await dev2Live.dispose();
  }, 60_000);
});
