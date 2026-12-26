import type { Result } from "../../../lib/ipc/result";
import type {
  AcceptedInvitation,
  CreatedInvitation,
  InvitationPreview,
  Organization,
  OrganizationMember,
  OrganizationMembership,
  OrganizationRole,
} from "./models";

/** Contract for organization data. Services depend on this, never on the Supabase client. */
export interface OrganizationRepository {
  listMine(): Promise<Result<OrganizationMembership[]>>;
  members(organizationId: string): Promise<Result<OrganizationMember[]>>;
  create(name: string): Promise<Result<Organization>>;
  convertToCompany(organizationId: string, name: string): Promise<Result<Organization>>;
  softDelete(organizationId: string, confirmName: string): Promise<Result<void>>;
  restore(organizationId: string): Promise<Result<Organization>>;
  listDeleted(): Promise<Result<Organization[]>>;
  removeMember(organizationId: string, userId: string): Promise<Result<void>>;
  changeMemberRole(organizationId: string, userId: string, role: OrganizationRole): Promise<Result<void>>;
  transferOwnership(organizationId: string, newOwnerId: string): Promise<Result<void>>;
  createInvitation(input: {
    organizationId: string;
    projectId?: string | null;
    teamId?: string | null;
    role: string;
    validDays?: number;
  }): Promise<Result<CreatedInvitation>>;
  previewInvitation(token: string): Promise<Result<InvitationPreview>>;
  acceptInvitation(token: string): Promise<Result<AcceptedInvitation>>;
}
