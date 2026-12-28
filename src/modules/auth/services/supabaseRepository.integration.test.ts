// @vitest-environment node
// Runs the real repository against a local Supabase (`supabase start`). Skipped
// unless SUPABASE_URL and SUPABASE_ANON_KEY are set, like test/integration in Flutter:
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<from supabase status> npx vitest run integration
import { describe, expect, it } from "vitest";

import type { AsyncStorage } from "../../../lib/ipc/authStorage";
import { createSupabase } from "../../../lib/supabase/client";
import { SupabaseAuthRepository } from "./supabaseRepository";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

function memoryStorage(): AsyncStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  };
}

function newRepo(storage = memoryStorage()) {
  const client = createSupabase({ url: url!, anonKey: anonKey! }, storage);
  const opened: string[] = [];
  const repo = new SupabaseAuthRepository(client, {
    openBrowser: async (u) => {
      opened.push(u);
      return true;
    },
  });
  return { repo, client, storage, opened };
}

async function getJson(address: string): Promise<Record<string, unknown>> {
  const body: unknown = await (await fetch(address)).json();
  return typeof body === "object" && body !== null ? Object.fromEntries(Object.entries(body)) : {};
}

/** The newest email to `to` carries the 6-digit code. */
async function latestCode(to: string): Promise<string> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const list = await getJson(`${mailpit}/api/v1/search?query=to:${encodeURIComponent(to)}`);
    const first: unknown = Array.isArray(list.messages) ? list.messages[0] : undefined;
    const id = typeof first === "object" && first !== null && "ID" in first ? String(first.ID) : undefined;
    if (id) {
      const text = (await getJson(`${mailpit}/api/v1/message/${id}`)).Text;
      const match = typeof text === "string" ? /\b(\d{6})\b/.exec(text) : null;
      if (match?.[1]) {
        await fetch(`${mailpit}/api/v1/messages`, { method: "DELETE", body: JSON.stringify({ IDs: [id] }) });
        return match[1];
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`no email for ${to}`);
}

const fresh = () => `tauri-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
const password = "correct-horse-1";

describe.skipIf(!url || !anonKey)("auth repository against local Supabase", () => {
  it("signs up with an emailed code, signs out, logs in, and restores the session", async () => {
    const { repo, storage } = newRepo();
    const email = fresh();

    expect((await repo.signUp({ fullName: "Maya Lin", email, password })).ok).toBe(true);
    const code = await latestCode(email);

    const wrong = await repo.verifyEmailCode({ email, code: "000000", purpose: "signUp" });
    expect(wrong).toMatchObject({ ok: false, failure: { kind: "auth", message: "That code is wrong or has expired." } });

    const verified = await repo.verifyEmailCode({ email, code, purpose: "signUp" });
    expect(verified.ok && verified.value).toMatchObject({ email, fullName: "Maya Lin", isAnonymous: false });
    expect([...storage.data.keys()].some((k) => k.startsWith("sb-"))).toBe(true);

    expect((await repo.signOut()).ok).toBe(true);
    expect(repo.currentUser).toBeNull();

    const bad = await repo.signInWithPassword({ email, password: "nope-nope" });
    expect(bad).toMatchObject({ ok: false, failure: { message: "Wrong email or password." } });

    const logged = await repo.signInWithPassword({ email, password });
    expect(logged.ok).toBe(true);

    // A new repository over the same storage finds the session again.
    const again = newRepo(storage);
    const restored = await again.repo.restoreSession();
    expect(restored.ok && restored.value?.email).toBe(email);
  }, 60_000);

  it("tells the user an email is already registered", async () => {
    const { repo } = newRepo();
    const email = fresh();
    await repo.signUp({ fullName: "A", email, password });
    await repo.verifyEmailCode({ email, code: await latestCode(email), purpose: "signUp" });
    await repo.signOut();
    const second = await newRepo().repo.signUp({ fullName: "B", email, password });
    expect(second).toMatchObject({ ok: false, failure: { message: "That email already has an account. Log in instead." } });
  }, 60_000);

  it("blocks login until the email is confirmed; the code then finishes sign-up", async () => {
    const { repo } = newRepo();
    const email = fresh();
    await repo.signUp({ fullName: "A", email, password });
    const code = await latestCode(email);
    const blocked = await repo.signInWithPassword({ email, password });
    expect(blocked).toMatchObject({ ok: false, failure: { kind: "emailNotConfirmed" } });
    // Supabase allows one email a minute to the same address.
    const again = await repo.resendEmailCode({ email, purpose: "signUp" });
    expect(again).toMatchObject({ ok: false, failure: { message: "Too many attempts. Try again in a minute." } });
    expect((await repo.verifyEmailCode({ email, code, purpose: "signUp" })).ok).toBe(true);
  }, 60_000);

  it("resets a forgotten password with an emailed code", async () => {
    const { repo } = newRepo();
    const email = fresh();
    await repo.signUp({ fullName: "A", email, password });
    await repo.verifyEmailCode({ email, code: await latestCode(email), purpose: "signUp" });
    await repo.signOut();

    expect((await repo.sendPasswordReset(email)).ok).toBe(true);
    const verified = await repo.verifyEmailCode({ email, code: await latestCode(email), purpose: "passwordReset" });
    expect(verified.ok).toBe(true);
    expect((await repo.updatePassword("a-brand-new-pass")).ok).toBe(true);
    await repo.signOut();
    expect((await repo.signInWithPassword({ email, password: "a-brand-new-pass" })).ok).toBe(true);

    const same = await repo.updatePassword("a-brand-new-pass");
    expect(same).toMatchObject({ ok: false, failure: { message: "Choose a password that is different from the old one." } });
  }, 60_000);

  it("does not reveal whether an email has an account", async () => {
    const { repo } = newRepo();
    expect((await repo.sendPasswordReset(fresh())).ok).toBe(true);
  }, 30_000);

  it("stores a profile picture and puts its URL on the user", async () => {
    const { repo } = newRepo();
    const email = fresh();
    await repo.signUp({ fullName: "A", email, password });
    await repo.verifyEmailCode({ email, code: await latestCode(email), purpose: "signUp" });
    const png = Uint8Array.from(
      atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
      (c) => c.charCodeAt(0),
    );
    const result = await repo.uploadAvatar({ bytes: png, extension: "png" });
    expect(result.ok && result.value.avatarUrl).toMatch(/\/storage\/v1\/object\/public\/avatars\/.+\.png$/);
  }, 60_000);

  it("reports a GitHub redirect error that nobody is waiting for", async () => {
    const { repo } = newRepo();
    const seen: string[] = [];
    await repo.handleCallback(
      new URL("api-caffeine-beta://auth-callback?error=access_denied&error_code=access_denied&error_description=Access+denied"),
    );
    repo.onCallbackError((f) => seen.push(f.message)); // the early error is delivered to the first listener
    expect(seen).toEqual(["GitHub sign-in was cancelled."]);
  });

  it("opens the browser for GitHub with a PKCE challenge, and Cancel ends the wait", async () => {
    const { repo, opened } = newRepo();
    const pending = repo.signInWithGitHub();
    for (let i = 0; i < 50 && opened.length === 0; i += 1) await new Promise((r) => setTimeout(r, 100));
    if (opened.length === 0) {
      // GitHub is not enabled on this project: the user gets a message instead.
      expect(await pending).toMatchObject({ ok: false, failure: { kind: "auth" } });
      return;
    }
    expect(opened[0]).toContain("/auth/v1/authorize?provider=github");
    expect(opened[0]).toContain("code_challenge");
    repo.cancelPendingGitHub();
    expect(await pending).toMatchObject({ ok: false, failure: { message: "GitHub sign-in was cancelled." } });
  }, 30_000);
});
