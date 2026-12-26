import type { Result } from "../../../lib/ipc/result";
import type { Team, TeamMember, TeamRole } from "./models";

export interface TeamRepository {
  list(organizationId: string): Promise<Result<Team[]>>;
  create(organizationId: string, name: string): Promise<Result<Team>>;
  rename(teamId: string, name: string): Promise<Result<Team>>;
  delete(teamId: string): Promise<Result<void>>;
  members(teamId: string): Promise<Result<TeamMember[]>>;
  setMemberRole(teamId: string, userId: string, role: TeamRole): Promise<Result<void>>;
  removeMember(teamId: string, userId: string): Promise<Result<void>>;
}
