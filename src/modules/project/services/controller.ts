import { fail, type Result } from "../../../lib/ipc/result";
import { validateName } from "../../../lib/names";
import { confirmProjectSwitch } from "../../../lib/workspace";
import { getProjectRepository } from "./instance";
import type { Project, ProjectRole } from "./models";
import {
  refreshCurrentProject,
  refreshProjectMembers,
  refreshProjects,
  refreshProjectTeams,
} from "./cache";
import { useProjectSelection } from "../store/selection";

const repository = getProjectRepository;

/** Port of `ProjectController`. */
export const projectController = {
  /** Opens a project once tabs allow leaving; null opens the organization's default. */
  async open(projectId: string | null, currentId?: string): Promise<boolean> {
    if (projectId !== null && projectId !== currentId && !(await confirmProjectSwitch())) return false;
    await useProjectSelection.getState().select(projectId);
    return true;
  },

  async create(organizationId: string, name: string): Promise<Result<Project>> {
    const valid = validateName(name, "Project name");
    if (valid.failure) return fail(valid.failure);
    const result = await repository().create(organizationId, valid.name);
    if (result.ok) await refreshProjects(organizationId);
    return result;
  },

  async rename(project: Project, name: string): Promise<Result<Project>> {
    const valid = validateName(name, "Project name");
    if (valid.failure) return fail(valid.failure);
    const result = await repository().rename(project.id, valid.name);
    if (result.ok) await Promise.all([refreshProjects(project.organizationId), refreshCurrentProject()]);
    return result;
  },

  async leave(project: Project): Promise<Result<void>> {
    const result = await repository().leave(project.id);
    if (result.ok) {
      await useProjectSelection.getState().select(null);
      await refreshProjects(project.organizationId);
    }
    return result;
  },

  async setMemberRole(projectId: string, userId: string, role: ProjectRole): Promise<Result<void>> {
    const result = await repository().setMemberRole(projectId, userId, role);
    if (result.ok) await refreshProjectMembers(projectId);
    return result;
  },

  async removeMember(projectId: string, userId: string): Promise<Result<void>> {
    const result = await repository().removeMember(projectId, userId);
    if (result.ok) await refreshProjectMembers(projectId);
    return result;
  },

  async setTeamRole(projectId: string, teamId: string, role: ProjectRole): Promise<Result<void>> {
    const result = await repository().setTeamRole(projectId, teamId, role);
    if (result.ok) await refreshProjectTeams(projectId);
    return result;
  },

  async removeTeam(projectId: string, teamId: string): Promise<Result<void>> {
    const result = await repository().removeTeam(projectId, teamId);
    if (result.ok) await refreshProjectTeams(projectId);
    return result;
  },
};
