export type TeamRole = "lead" | "member";

export interface Team {
  id: string;
  organizationId: string;
  name: string;
}

export interface TeamMember {
  userId: string;
  role: TeamRole;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}
