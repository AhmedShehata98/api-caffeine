export type ProjectRole = "viewer" | "editor";

export const canEdit = (role: ProjectRole | null | undefined) => role === "editor";

/** `editor` and `viewer` only; anything else is no role. */
export function parseProjectRole(value: unknown): ProjectRole | null {
  return value === "editor" || value === "viewer" ? value : null;
}

export interface Project {
  id: string;
  organizationId: string;
  name: string;
}

export interface ProjectMember {
  userId: string;
  role: ProjectRole;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}

export interface ProjectTeamAccess {
  teamId: string;
  teamName: string;
  role: ProjectRole;
}
