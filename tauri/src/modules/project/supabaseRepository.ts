import type { SupabaseClient } from "@supabase/supabase-js";

import type { Result } from "../../lib/ipc/result";
import { guard, must } from "../../lib/supabase/guard";
import { firstRow, isRow, optString, reqString, rowsOf, type Row } from "../../lib/supabase/rows";
import { userPart } from "../organization/supabaseRepository";
import { parseProjectRole, type Project, type ProjectMember, type ProjectRole, type ProjectTeamAccess } from "./models";
import type { ProjectRepository } from "./repository";

function toProject(row: Row): Project {
  return { id: reqString(row, "id"), organizationId: reqString(row, "organization_id"), name: reqString(row, "name") };
}

export class SupabaseProjectRepository implements ProjectRepository {
  constructor(private readonly client: SupabaseClient) {}

  /** Row Level Security limits every query to projects the user can read. */
  private async first(filter: { organizationId?: string; projectId?: string }): Promise<Project | null> {
    let query = this.client.from("projects").select().is("deleted_at", null);
    if (filter.organizationId) query = query.eq("organization_id", filter.organizationId);
    if (filter.projectId) query = query.eq("id", filter.projectId);
    const row = must(await query.order("created_at").limit(1).maybeSingle());
    return isRow(row) ? toProject(row) : null;
  }

  loadDefault(input: { organizationId?: string | null; projectId?: string | null }): Promise<Result<Project>> {
    return guard(async () => {
      const project =
        (input.projectId ? await this.first({ projectId: input.projectId }) : null) ??
        (input.organizationId ? await this.first({ organizationId: input.organizationId }) : null) ??
        (await this.first({}));
      if (!project) throw { kind: "storage", message: "No project found." };
      return project;
    });
  }

  list(organizationId: string): Promise<Result<Project[]>> {
    return guard(async () =>
      rowsOf(
        must(
          await this.client
            .from("projects")
            .select()
            .eq("organization_id", organizationId)
            .is("deleted_at", null)
            .order("created_at"),
        ),
      ).map(toProject),
    );
  }

  roleOf(projectId: string): Promise<Result<ProjectRole | null>> {
    return guard(async () => parseProjectRole(must(await this.client.rpc("project_role", { proj_id: projectId }))));
  }

  create(organizationId: string, name: string): Promise<Result<Project>> {
    return guard(async () =>
      toProject(firstRow(must(await this.client.rpc("create_project", { org_id: organizationId, project_name: name })))),
    );
  }

  rename(projectId: string, name: string): Promise<Result<Project>> {
    return guard(async () =>
      toProject(firstRow(must(await this.client.from("projects").update({ name }).eq("id", projectId).select().single()))),
    );
  }

  leave(projectId: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.rpc("leave_project", { proj_id: projectId }));
    });
  }

  members(projectId: string): Promise<Result<ProjectMember[]>> {
    return guard(async () =>
      rowsOf(
        must(
          await this.client
            .from("project_members")
            .select("user_id, role, users(name:full_name, email, avatar_url)")
            .eq("project_id", projectId)
            .order("created_at"),
        ),
      ).map((row) => ({
        userId: reqString(row, "user_id"),
        role: parseProjectRole(row.role) ?? "viewer",
        ...userPart(row),
      })),
    );
  }

  teams(projectId: string): Promise<Result<ProjectTeamAccess[]>> {
    return guard(async () =>
      rowsOf(
        must(
          await this.client
            .from("project_teams")
            .select("team_id, role, teams(name)")
            .eq("project_id", projectId)
            .order("created_at"),
        ),
      ).map((row) => ({
        teamId: reqString(row, "team_id"),
        teamName: (isRow(row.teams) ? optString(row.teams, "name") : null) ?? "",
        role: parseProjectRole(row.role) ?? "viewer",
      })),
    );
  }

  setMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("project_members").upsert({ project_id: projectId, user_id: userId, role }));
    });
  }

  removeMember(projectId: string, userId: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("project_members").delete().eq("project_id", projectId).eq("user_id", userId));
    });
  }

  setTeamRole(projectId: string, teamId: string, role: ProjectRole): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("project_teams").upsert({ project_id: projectId, team_id: teamId, role }));
    });
  }

  removeTeam(projectId: string, teamId: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("project_teams").delete().eq("project_id", projectId).eq("team_id", teamId));
    });
  }
}
