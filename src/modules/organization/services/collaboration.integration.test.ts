// @vitest-environment node
// Real PostgREST/RPC checks of the collaboration rules against a local Supabase
// seeded by `supabase db reset` (never production):
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<from supabase status> npx vitest run collaboration
// Uses the seed users dev@ (owner of "Dev Team") and dev2@ (member, viewer on "Platform").
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { AsyncStorage } from "../../../lib/ipc/authStorage";
import { createSupabase } from "../../../lib/supabase/client";
import { SupabaseAuditRepository } from "../../audit/services/supabaseRepository";
import { SupabaseProjectRepository } from "../../project/services/supabaseRepository";
import { SupabaseTeamRepository } from "../../team/services/supabaseRepository";
import { SupabaseOrganizationRepository } from "./supabaseRepository";
import { invitationFailureMessage } from "./service";

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;

const platformId = "55555555-5555-5555-5555-555555555555";
const dev2Id = "22222222-2222-2222-2222-222222222222";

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

function value<T>(result: { ok: boolean } & ({ ok: true; value: T } | { ok: false; failure: unknown })): T {
  if (!result.ok) throw new Error(`expected success: ${JSON.stringify("failure" in result ? result.failure : null)}`);
  return result.value;
}

describe.skipIf(!url || !anonKey)("collaboration against local Supabase", () => {
  it("roles decide what each user can read and write", async () => {
    const dev2 = await signIn("dev2@api-caffeine.local");
    const projects = new SupabaseProjectRepository(dev2);
    expect(value(await projects.roleOf(platformId))).toBe("viewer");
    const denied = await new SupabaseProjectRepository(dev2).setMemberRole(platformId, dev2Id, "editor");
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.failure.message).toBe("Permission denied for this action");
  }, 30_000);

  it("invite, role changes, removal, delete and restore", async () => {
    const owner = await signIn("dev@api-caffeine.local");
    const member = await signIn("dev2@api-caffeine.local");
    const ownerOrgs = new SupabaseOrganizationRepository(owner);
    const memberOrgs = new SupabaseOrganizationRepository(member);
    const ownerProjects = new SupabaseProjectRepository(owner);
    const memberProjects = new SupabaseProjectRepository(member);

    const name = `E2E ${Date.now()}`;
    const org = value(await ownerOrgs.create(name));
    expect(org).toMatchObject({ name, type: "company" });
    expect(value(await ownerOrgs.listMine()).find((m) => m.organization.id === org.id)?.role).toBe("owner");
    const project = value(await ownerProjects.create(org.id, "Shared"));
    expect(value(await ownerProjects.list(org.id)).map((p) => p.name)).toContain("Shared");

    // Invite as editor, preview and accept.
    const invite = value(
      await ownerOrgs.createInvitation({ organizationId: org.id, projectId: project.id, role: "editor" }),
    );
    const preview = value(await memberOrgs.previewInvitation(invite.token));
    expect(preview).toMatchObject({ status: "valid", organizationName: name, projectName: "Shared" });
    const accepted = value(await memberOrgs.acceptInvitation(invite.token));
    expect(accepted).toMatchObject({ organizationId: org.id, projectId: project.id });
    expect(value(await memberProjects.roleOf(project.id))).toBe("editor");
    const members = value(await ownerOrgs.members(org.id));
    expect(members.map((m) => m.userId)).toContain(dev2Id);
    expect(value(await ownerProjects.members(project.id)).find((m) => m.userId === dev2Id)?.role).toBe("editor");

    // Lowered role.
    expect((await ownerProjects.setMemberRole(project.id, dev2Id, "viewer")).ok).toBe(true);
    expect(value(await memberProjects.roleOf(project.id))).toBe("viewer");

    // Removed from the project: no role, and the used link cannot bring them back.
    expect((await ownerProjects.removeMember(project.id, dev2Id)).ok).toBe(true);
    expect(value(await memberProjects.roleOf(project.id))).toBeNull();
    const again = await memberOrgs.acceptInvitation(invite.token);
    expect(!again.ok && invitationFailureMessage(again.failure)).toBe("Invitation already used");

    // Delete needs the exact name; the owner can restore.
    expect((await ownerOrgs.softDelete(org.id, "wrong")).ok).toBe(false);
    expect((await ownerOrgs.softDelete(org.id, name)).ok).toBe(true);
    expect(value(await ownerOrgs.listDeleted()).map((o) => o.id)).toContain(org.id);
    expect(value(await ownerOrgs.listMine()).some((m) => m.organization.id === org.id)).toBe(false);
    expect((await ownerOrgs.restore(org.id)).ok).toBe(true);

    // Org roles and ownership transfer.
    const join = value(await ownerOrgs.createInvitation({ organizationId: org.id, role: "member" }));
    expect((await memberOrgs.acceptInvitation(join.token)).ok).toBe(true);
    expect((await ownerOrgs.changeMemberRole(org.id, dev2Id, "admin")).ok).toBe(true);
    expect(value(await ownerOrgs.members(org.id)).find((m) => m.userId === dev2Id)?.role).toBe("admin");
    expect((await ownerOrgs.transferOwnership(org.id, dev2Id)).ok).toBe(true);
    expect(value(await ownerOrgs.listMine()).find((m) => m.organization.id === org.id)?.role).toBe("admin");

    // The audit log is visible to the admin and has the earlier actions.
    const audit = new SupabaseAuditRepository(owner);
    const entries = value(await audit.list({ organizationId: org.id }));
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e) => e.organizationId === org.id)).toBe(true);
    const sorted = entries.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    expect(entries.map((e) => e.id)).toEqual(sorted.map((e) => e.id));
    const none = value(await audit.list({ organizationId: org.id, entityType: "no_such_type" }));
    expect(none).toEqual([]);
  }, 60_000);

  it("teams: create, add and remove members, rename, give a project role, delete", async () => {
    const owner = await signIn("dev@api-caffeine.local");
    const member = await signIn("dev2@api-caffeine.local");
    const ownerOrgs = new SupabaseOrganizationRepository(owner);
    const teams = new SupabaseTeamRepository(owner);
    const projects = new SupabaseProjectRepository(owner);

    const org = value(await ownerOrgs.create(`Teams ${Date.now()}`));
    const join = value(await ownerOrgs.createInvitation({ organizationId: org.id, role: "member" }));
    expect((await new SupabaseOrganizationRepository(member).acceptInvitation(join.token)).ok).toBe(true);

    const team = value(await teams.create(org.id, "Backend"));
    expect(value(await teams.list(org.id)).map((t) => t.name)).toEqual(["Backend"]);
    expect((await teams.setMemberRole(team.id, dev2Id, "member")).ok).toBe(true);
    expect(value(await teams.members(team.id)).find((m) => m.userId === dev2Id)).toMatchObject({ role: "member" });
    expect((await teams.setMemberRole(team.id, dev2Id, "lead")).ok).toBe(true);
    expect(value(await teams.members(team.id)).find((m) => m.userId === dev2Id)?.role).toBe("lead");
    expect(value(await teams.rename(team.id, "Platform team")).name).toBe("Platform team");

    const project = value(await projects.create(org.id, "Api"));
    expect((await projects.setTeamRole(project.id, team.id, "editor")).ok).toBe(true);
    expect(value(await projects.teams(project.id))).toEqual([
      { teamId: team.id, teamName: "Platform team", role: "editor" },
    ]);
    // The team's role reaches its members.
    expect(value(await new SupabaseProjectRepository(member).roleOf(project.id))).toBe("editor");
    expect(value(await new SupabaseProjectRepository(member).loadDefault({ projectId: project.id })).id).toBe(project.id);

    expect((await projects.removeTeam(project.id, team.id)).ok).toBe(true);
    expect((await teams.removeMember(team.id, dev2Id)).ok).toBe(true);
    expect((await teams.delete(team.id)).ok).toBe(true);
    expect(value(await teams.list(org.id))).toEqual([]);

    // Leaving a project that has a direct role.
    expect((await projects.setMemberRole(project.id, dev2Id, "viewer")).ok).toBe(true);
    expect((await new SupabaseProjectRepository(member).leave(project.id)).ok).toBe(true);
    expect(value(await new SupabaseProjectRepository(member).roleOf(project.id))).toBeNull();
    expect(value(await projects.rename(project.id, "Api v2")).name).toBe("Api v2");
  }, 60_000);

  it("falls back from a missing project to the organization, then to any project", async () => {
    const dev = await signIn("dev@api-caffeine.local");
    const projects = new SupabaseProjectRepository(dev);
    const first = value(await projects.loadDefault({}));
    const byOrg = value(await projects.loadDefault({ organizationId: first.organizationId }));
    expect(byOrg.organizationId).toBe(first.organizationId);
    const stale = value(
      await projects.loadDefault({ projectId: "00000000-0000-0000-0000-000000000000", organizationId: first.organizationId }),
    );
    expect(stale.organizationId).toBe(first.organizationId);
  }, 30_000);
});
