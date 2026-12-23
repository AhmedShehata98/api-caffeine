import type { SupabaseClient } from "@supabase/supabase-js";

import type { Result } from "../../lib/ipc/result";
import { guard, must } from "../../lib/supabase/guard";
import { firstRow, reqString, rowsOf, type Row } from "../../lib/supabase/rows";
import { userPart } from "../organization/supabaseRepository";
import type { Team, TeamMember, TeamRole } from "./models";
import type { TeamRepository } from "./repository";

function toTeam(row: Row): Team {
  return { id: reqString(row, "id"), organizationId: reqString(row, "organization_id"), name: reqString(row, "name") };
}

export class SupabaseTeamRepository implements TeamRepository {
  constructor(private readonly client: SupabaseClient) {}

  list(organizationId: string): Promise<Result<Team[]>> {
    return guard(async () =>
      rowsOf(must(await this.client.from("teams").select().eq("organization_id", organizationId).order("name"))).map(toTeam),
    );
  }

  create(organizationId: string, name: string): Promise<Result<Team>> {
    return guard(async () =>
      toTeam(firstRow(must(await this.client.rpc("create_team", { org_id: organizationId, team_name: name })))),
    );
  }

  rename(teamId: string, name: string): Promise<Result<Team>> {
    return guard(async () =>
      toTeam(firstRow(must(await this.client.from("teams").update({ name }).eq("id", teamId).select().single()))),
    );
  }

  delete(teamId: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("teams").delete().eq("id", teamId));
    });
  }

  members(teamId: string): Promise<Result<TeamMember[]>> {
    return guard(async () =>
      rowsOf(
        must(
          await this.client
            .from("team_members")
            .select("user_id, role, users(name:full_name, email, avatar_url)")
            .eq("team_id", teamId)
            .order("created_at"),
        ),
      ).map((row) => ({
        userId: reqString(row, "user_id"),
        role: ((): TeamRole => (row.role === "lead" ? "lead" : "member"))(),
        ...userPart(row),
      })),
    );
  }

  setMemberRole(teamId: string, userId: string, role: TeamRole): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("team_members").upsert({ team_id: teamId, user_id: userId, role }));
    });
  }

  removeMember(teamId: string, userId: string): Promise<Result<void>> {
    return guard(async () => {
      must(await this.client.from("team_members").delete().eq("team_id", teamId).eq("user_id", userId));
    });
  }
}
