export type OrganizationType = "personal" | "company";
export type OrganizationRole = "owner" | "admin" | "member";

export const isAdminRole = (role: OrganizationRole) => role === "owner" || role === "admin";

export interface Organization {
  id: string;
  name: string;
  type: OrganizationType;
  ownerId: string | null;
  logoUrl: string | null;
  deletedAt: string | null;
  createdAt: string | null;
}

export interface OrganizationMembership {
  organization: Organization;
  role: OrganizationRole;
}

export interface OrganizationMember {
  userId: string;
  role: OrganizationRole;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}

/** Name, else email, else the first 8 characters of the id. */
export function memberDisplayName(member: Pick<OrganizationMember, "name" | "email" | "userId">): string {
  for (const value of [member.name, member.email]) {
    if (value) return value;
  }
  return member.userId.length > 8 ? member.userId.slice(0, 8) : member.userId;
}

export interface CreatedInvitation {
  id: string;
  token: string;
  expiresAt: string;
}

export const invitationLink = (invitation: Pick<CreatedInvitation, "token">) =>
  `api-caffeine://invite/${invitation.token}`;

export interface InvitationPreview {
  organizationName: string;
  projectName: string | null;
  teamName: string | null;
  role: string;
  expiresAt: string;
  /** `pending`, `expired`, `used`... */
  status: string;
}

export interface AcceptedInvitation {
  organizationId: string;
  projectId: string | null;
  teamId: string | null;
  role: string;
}
