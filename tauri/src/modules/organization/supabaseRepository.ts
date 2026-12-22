import type { SupabaseClient } from "@supabase/supabase-js";

import { fail, type Result } from "../../lib/ipc/result";
import { guard, must } from "../../lib/supabase/guard";
import { firstRow, isRow, optString, reqString, rowsOf, type Row } from "../../lib/supabase/rows";
import type {
  AcceptedInvitation,
  CreatedInvitation,
  InvitationPreview,
  Organization,
  OrganizationMember,
  OrganizationMembership,
  OrganizationRole,
  OrganizationType,
} from "./models";
import type { OrganizationRepository } from "./repository";

const roles: OrganizationRole[] = ["owner", "admin", "member"];

function role(value: unknown): OrganizationRole {
  const found = roles.find((r) => r === value);
  if (!found) throw new Error("Unknown role.");
  return found;
}

export function toOrganization(row: Row): Organization {
  return {
    id: reqString(row, "id"),
    name: reqString(row, "name"),
    type: ((): OrganizationType => (row.type === "company" ? "company" : "personal"))(),
    ownerId: optString(row, "owner_id"),
    logoUrl: optString(row, "logo_url"),
    deletedAt: optString(row, "deleted_at"),
    createdAt: optString(row, "created_at"),
  };
}

/** The joined `users(name:full_name, email, avatar_url)` part of a member row. */
export function userPart(row: Row): { name: string | null; email: string | null; avatarUrl: string | null } {
  const user = isRow(row.users) ? row.users : {};
  return { name: optString(user, "name"), email: optString(user, "email"), avatarUrl: optString(user, "avatar_url") };
}

const oldestFirst = (a: OrganizationMembership, b: OrganizationMembership) => {
  const x = a.organization.createdAt;
  const y = b.organization.createdAt;
  return x === null || y === null ? 0 : Date.parse(x) - Date.parse(y);
};

export class SupabaseOrganizationRepository implements OrganizationRepository {
  constructor(private readonly client: SupabaseClient) {}

  listMine(): Promise<Result<OrganizationMembership[]>> {
    return guard(async () => {
      const { data } = await this.client.auth.getUser();
      const userId = data.user?.id;
      if (!userId) throw { kind: "auth", message: "No active session." };
      const rows = must(
        await this.client
          .from("organization_members")
          .select("role, organizations!inner(*)")
          .eq("user_id", userId)
          .is("organizations.deleted_at", null),
      );
      return rowsOf(rows)
        .map((row) => ({
          organization: toOrganization(isRow(row.organizations) ? row.organizations : {}),
          role: role(row.role),
        }))
        .toSorted(oldestFirst);
    });
  }

  members(organizationId: string): Promise<Result<OrganizationMember[]>> {
    return guard(async () => {
      const rows = must(
        await this.client
          .from("organization_members")
          .select("user_id, role, users(name:full_name, email, avatar_url)")
          .eq("organization_id", organizationId)
          .order("created_at"),
      );
      return rowsOf(rows).map((row) => ({ userId: reqString(row, "user_id"), role: role(row.role), ...userPart(row) }));
    });
  }

  private rpc<T>(fn: string, params: Record<string, unknown>, parse: (data: unknown) => T): Promise<Result<T>> {
    return guard(async () => parse(must(await this.client.rpc(fn, params))));
  }

  create(name: string) {
    return this.rpc("create_organization", { org_name: name }, (d) => toOrganization(firstRow(d)));
  }

  convertToCompany(organizationId: string, name: string) {
    return this.rpc("convert_personal_to_company", { org_id: organizationId, org_name: name }, (d) =>
      toOrganization(firstRow(d)),
    );
  }

  softDelete(organizationId: string, confirmName: string) {
    return this.rpc("soft_delete_organization", { org_id: organizationId, confirm_name: confirmName }, () => undefined);
  }

  restore(organizationId: string) {
    return this.rpc("restore_organization", { org_id: organizationId }, (d) => toOrganization(firstRow(d)));
  }

  listDeleted() {
    return this.rpc("list_deleted_organizations", {}, (d) => rowsOf(d).map(toOrganization));
  }

  removeMember(organizationId: string, userId: string) {
    return this.rpc("remove_member", { org_id: organizationId, member_id: userId }, () => undefined);
  }

  changeMemberRole(organizationId: string, userId: string, newRole: OrganizationRole) {
    return this.rpc(
      "change_member_role",
      { org_id: organizationId, member_id: userId, new_role: newRole },
      () => undefined,
    );
  }

  transferOwnership(organizationId: string, newOwnerId: string) {
    return this.rpc("transfer_ownership", { org_id: organizationId, new_owner_id: newOwnerId }, () => undefined);
  }

  createInvitation(input: {
    organizationId: string;
    projectId?: string | null;
    teamId?: string | null;
    role: string;
    validDays?: number;
  }): Promise<Result<CreatedInvitation>> {
    return this.rpc(
      "create_invitation",
      {
        org_id: input.organizationId,
        project_id: input.projectId ?? null,
        team_id: input.teamId ?? null,
        role: input.role,
        valid_days: input.validDays ?? 7,
      },
      (d) => {
        const row = firstRow(d);
        return { id: reqString(row, "invitation_id"), token: reqString(row, "token"), expiresAt: reqString(row, "expires_at") };
      },
    );
  }

  previewInvitation(token: string): Promise<Result<InvitationPreview>> {
    return this.rpc("preview_invitation", { invite_token: token }, (d) => {
      const row = firstRow(d);
      return {
        organizationName: reqString(row, "organization_name"),
        projectName: optString(row, "project_name"),
        teamName: optString(row, "team_name"),
        role: reqString(row, "role"),
        expiresAt: reqString(row, "expires_at"),
        status: reqString(row, "status"),
      };
    });
  }

  acceptInvitation(token: string): Promise<Result<AcceptedInvitation>> {
    return this.rpc("accept_invitation", { invite_token: token }, (d) => {
      const row = firstRow(d);
      return {
        organizationId: reqString(row, "organization_id"),
        projectId: optString(row, "project_id"),
        teamId: optString(row, "team_id"),
        role: reqString(row, "role"),
      };
    });
  }
}

export const noSession = () => fail({ kind: "auth", message: "No active session." });
