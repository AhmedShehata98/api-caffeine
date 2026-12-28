import { fail, ok, type Result } from "../lib/ipc/result";
import type { AuditEntry } from "../modules/audit/services/models";
import type { AuditRepository } from "../modules/audit/services/repository";
import type {
  AcceptedInvitation,
  CreatedInvitation,
  InvitationPreview,
  Organization,
  OrganizationMember,
  OrganizationMembership,
  OrganizationRole,
} from "../modules/organization/services/models";
import type { OrganizationRepository } from "../modules/organization/services/repository";
import type { Project, ProjectMember, ProjectRole, ProjectTeamAccess } from "../modules/project/services/models";
import type { ProjectRepository } from "../modules/project/services/repository";
import type { Team, TeamMember, TeamRole } from "../modules/team/services/models";
import type { TeamRepository } from "../modules/team/services/repository";

const person = (userId: string, role: OrganizationRole, name: string): OrganizationMember => ({
  userId,
  role,
  name,
  email: `${name.toLowerCase().replace(/\s/g, ".")}@acme.dev`,
  avatarUrl: null,
});

const org = (id: string, name: string, type: "personal" | "company", createdAt: string): Organization => ({
  id,
  name,
  type,
  ownerId: "u-1",
  logoUrl: null,
  deletedAt: null,
  createdAt,
});

/** One in-memory world behind all four repository contracts. The signed-in user is `u-1` (Maya Lin). */
export function fakeWorkspace() {
  const orgs: OrganizationMembership[] = [
    { organization: org("o-personal", "Maya's workspace", "personal", "2026-01-01T00:00:00Z"), role: "owner" },
    { organization: org("o-acme", "Acme", "company", "2026-02-01T00:00:00Z"), role: "owner" },
  ];
  const deleted: Organization[] = [];
  const members: Record<string, OrganizationMember[]> = {
    "o-personal": [person("u-1", "owner", "Maya Lin")],
    "o-acme": [person("u-1", "owner", "Maya Lin"), person("u-2", "member", "Omar Haddad"), person("u-3", "admin", "Lena Park")],
  };
  const teams: Team[] = [{ id: "t-1", organizationId: "o-acme", name: "Backend" }];
  const teamMembers: Record<string, TeamMember[]> = {
    "t-1": [{ userId: "u-2", role: "lead", name: "Omar Haddad", email: "omar@acme.dev", avatarUrl: null }],
  };
  const projects: Project[] = [
    { id: "p-personal", organizationId: "o-personal", name: "My Workspace" },
    { id: "p-api", organizationId: "o-acme", name: "Public API" },
    { id: "p-web", organizationId: "o-acme", name: "Web" },
  ];
  const projectMembers: Record<string, ProjectMember[]> = {
    "p-api": [{ userId: "u-1", role: "editor", name: "Maya Lin", email: "maya@acme.dev", avatarUrl: null }],
  };
  const projectTeams: Record<string, ProjectTeamAccess[]> = {};
  const roles: Record<string, ProjectRole | null> = { "p-personal": "editor", "p-api": "editor", "p-web": "editor" };
  const audit: AuditEntry[] = [];
  const log: string[] = [];
  let counter = 0;
  const next = (prefix: string) => `${prefix}-${++counter}`;

  const organizations: OrganizationRepository = {
    listMine: async () => ok(orgs.map((m) => ({ ...m }))),
    members: async (id) => ok([...(members[id] ?? [])]),
    create: async (name) => {
      const created = org(next("o"), name, "company", "2026-03-01T00:00:00Z");
      orgs.push({ organization: created, role: "owner" });
      members[created.id] = [person("u-1", "owner", "Maya Lin")];
      projects.push({ id: next("p"), organizationId: created.id, name: "Default" });
      log.push(`create ${name}`);
      return ok(created);
    },
    convertToCompany: async (id, name) => {
      const found = orgs.find((m) => m.organization.id === id);
      if (!found) return fail({ kind: "storage", message: "Not found" });
      found.organization = { ...found.organization, type: "company", name };
      return ok(found.organization);
    },
    softDelete: async (id, confirmName) => {
      const index = orgs.findIndex((m) => m.organization.id === id);
      const found = orgs[index];
      if (!found || found.organization.name !== confirmName) {
        return fail({ kind: "storage", message: "The name does not match." });
      }
      orgs.splice(index, 1);
      deleted.push({ ...found.organization, deletedAt: "2026-03-02T00:00:00Z" });
      return ok(undefined);
    },
    restore: async (id) => {
      const index = deleted.findIndex((o) => o.id === id);
      const found = deleted[index];
      if (!found) return fail({ kind: "storage", message: "Not found" });
      deleted.splice(index, 1);
      const restored = { ...found, deletedAt: null };
      orgs.push({ organization: restored, role: "owner" });
      return ok(restored);
    },
    listDeleted: async () => ok([...deleted]),
    removeMember: async (id, userId) => {
      members[id] = (members[id] ?? []).filter((m) => m.userId !== userId);
      return ok(undefined);
    },
    changeMemberRole: async (id, userId, role) => {
      members[id] = (members[id] ?? []).map((m) => (m.userId === userId ? { ...m, role } : m));
      return ok(undefined);
    },
    transferOwnership: async (id, userId) => {
      members[id] = (members[id] ?? []).map((m) =>
        m.userId === userId ? { ...m, role: "owner" } : m.role === "owner" ? { ...m, role: "admin" } : m,
      );
      const mine = orgs.find((m) => m.organization.id === id);
      if (mine) mine.role = "admin";
      return ok(undefined);
    },
    createInvitation: async (input): Promise<Result<CreatedInvitation>> => {
      log.push(`invite ${input.organizationId} ${input.projectId ?? "-"} ${input.teamId ?? "-"} ${input.role} ${input.validDays ?? 7}`);
      return ok({ id: next("i"), token: "tok-abcdefghijklmnop", expiresAt: "2026-12-26T00:00:00Z" });
    },
    previewInvitation: async (token): Promise<Result<InvitationPreview>> => {
      if (token === "used-abcdefghijklmnop") {
        return ok({ organizationName: "Acme", projectName: null, teamName: null, role: "member", expiresAt: "2026-12-26T00:00:00Z", status: "used" });
      }
      if (token === "gone-abcdefghijklmnop") return fail({ kind: "storage", message: "This invitation is not valid.", reason: "invitation_not_found" });
      return ok({
        organizationName: "Acme",
        projectName: "Public API",
        teamName: null,
        role: "editor",
        expiresAt: "2026-12-26T00:00:00Z",
        status: "valid",
      });
    },
    acceptInvitation: async (): Promise<Result<AcceptedInvitation>> =>
      ok({ organizationId: "o-acme", projectId: "p-api", teamId: null, role: "editor" }),
  };

  const teamRepo: TeamRepository = {
    list: async (id) => ok(teams.filter((t) => t.organizationId === id)),
    create: async (organizationId, name) => {
      const created = { id: next("t"), organizationId, name };
      teams.push(created);
      return ok(created);
    },
    rename: async (id, name) => {
      const found = teams.find((t) => t.id === id);
      if (!found) return fail({ kind: "storage", message: "Not found" });
      found.name = name;
      return ok({ ...found });
    },
    delete: async (id) => {
      const index = teams.findIndex((t) => t.id === id);
      if (index >= 0) teams.splice(index, 1);
      return ok(undefined);
    },
    members: async (id) => ok([...(teamMembers[id] ?? [])]),
    setMemberRole: async (id, userId, role: TeamRole) => {
      const existing = teamMembers[id] ?? [];
      const known = Object.values(members).flat().find((m) => m.userId === userId);
      teamMembers[id] = existing.some((m) => m.userId === userId)
        ? existing.map((m) => (m.userId === userId ? { ...m, role } : m))
        : [...existing, { userId, role, name: known?.name ?? null, email: known?.email ?? null, avatarUrl: null }];
      return ok(undefined);
    },
    removeMember: async (id, userId) => {
      teamMembers[id] = (teamMembers[id] ?? []).filter((m) => m.userId !== userId);
      return ok(undefined);
    },
  };

  const projectRepo: ProjectRepository = {
    loadDefault: async ({ organizationId, projectId }) => {
      const found =
        projects.find((p) => p.id === projectId) ??
        projects.find((p) => p.organizationId === organizationId) ??
        projects[0];
      return found ? ok(found) : fail({ kind: "storage", message: "No project found." });
    },
    list: async (id) => ok(projects.filter((p) => p.organizationId === id)),
    roleOf: async (id) => ok(roles[id] ?? null),
    create: async (organizationId, name) => {
      const created = { id: next("p"), organizationId, name };
      projects.push(created);
      roles[created.id] = "editor";
      return ok(created);
    },
    rename: async (id, name) => {
      const found = projects.find((p) => p.id === id);
      if (!found) return fail({ kind: "storage", message: "Not found" });
      found.name = name;
      return ok({ ...found });
    },
    leave: async (id) => {
      projectMembers[id] = (projectMembers[id] ?? []).filter((m) => m.userId !== "u-1");
      return ok(undefined);
    },
    members: async (id) => ok([...(projectMembers[id] ?? [])]),
    teams: async (id) => ok([...(projectTeams[id] ?? [])]),
    setMemberRole: async (id, userId, role) => {
      const existing = projectMembers[id] ?? [];
      const known = Object.values(members).flat().find((m) => m.userId === userId);
      projectMembers[id] = existing.some((m) => m.userId === userId)
        ? existing.map((m) => (m.userId === userId ? { ...m, role } : m))
        : [...existing, { userId, role, name: known?.name ?? null, email: known?.email ?? null, avatarUrl: null }];
      return ok(undefined);
    },
    removeMember: async (id, userId) => {
      projectMembers[id] = (projectMembers[id] ?? []).filter((m) => m.userId !== userId);
      return ok(undefined);
    },
    setTeamRole: async (id, teamId, role) => {
      const name = teams.find((t) => t.id === teamId)?.name ?? "";
      projectTeams[id] = [...(projectTeams[id] ?? []).filter((t) => t.teamId !== teamId), { teamId, teamName: name, role }];
      return ok(undefined);
    },
    removeTeam: async (id, teamId) => {
      projectTeams[id] = (projectTeams[id] ?? []).filter((t) => t.teamId !== teamId);
      return ok(undefined);
    },
  };

  const auditRepo: AuditRepository = {
    list: async (filter) => ok(audit.filter((e) => e.organizationId === filter.organizationId)),
  };

  return { organizations, teams: teamRepo, projects: projectRepo, audit: auditRepo, data: { orgs, members, projects, roles, audit, log } };
}
