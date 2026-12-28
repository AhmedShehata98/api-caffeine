import type { Result } from "../../../lib/ipc/result";
import type { Project, ProjectMember, ProjectRole, ProjectTeamAccess } from "./models";

export interface ProjectRepository {
  /** The remembered project, else the first of the organization, else the first the user can read. */
  loadDefault(input: { organizationId?: string | null; projectId?: string | null }): Promise<Result<Project>>;
  list(organizationId: string): Promise<Result<Project[]>>;
  roleOf(projectId: string): Promise<Result<ProjectRole | null>>;
  create(organizationId: string, name: string): Promise<Result<Project>>;
  rename(projectId: string, name: string): Promise<Result<Project>>;
  leave(projectId: string): Promise<Result<void>>;
  members(projectId: string): Promise<Result<ProjectMember[]>>;
  teams(projectId: string): Promise<Result<ProjectTeamAccess[]>>;
  setMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<Result<void>>;
  removeMember(projectId: string, userId: string): Promise<Result<void>>;
  setTeamRole(projectId: string, teamId: string, role: ProjectRole): Promise<Result<void>>;
  removeTeam(projectId: string, teamId: string): Promise<Result<void>>;
}
