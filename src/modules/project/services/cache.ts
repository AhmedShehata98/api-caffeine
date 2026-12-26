import { useQuery } from "@tanstack/react-query";

import { queryClient, unwrap } from "../../../lib/query";
import { useSession } from "../../auth/auth";
import { useOrganizationSelection } from "../../organization/organization";
import { getProjectRepository } from "./instance";
import { canEdit, type Project, type ProjectMember, type ProjectRole, type ProjectTeamAccess } from "./models";
import { useProjectSelection } from "../store/selection";

export const projectKeys = {
  current: ["project", "current"] as const,
  inOrganization: (organizationId: string) => ["projects", organizationId] as const,
  role: (projectId: string) => ["project", projectId, "role"] as const,
  members: (projectId: string) => ["project", projectId, "members"] as const,
  teams: (projectId: string) => ["project", projectId, "teams"] as const,
};

/** The chosen project, else the organization's first one, else any the user can read. */
export function useCurrentProject() {
  const user = useSession();
  const organizationId = useOrganizationSelection((s) => s.selectedId);
  const projectId = useProjectSelection((s) => s.selectedId);
  const organizationReady = useOrganizationSelection((s) => s.ready);
  const projectReady = useProjectSelection((s) => s.ready);
  const ready = organizationReady && projectReady;
  return useQuery<Project>({
    queryKey: [...projectKeys.current, user?.id ?? null, organizationId, projectId],
    queryFn: () => unwrap(getProjectRepository().loadDefault({ organizationId, projectId })),
    enabled: user !== null && ready,
  });
}

export function useOrganizationProjects(organizationId: string | undefined) {
  return useQuery<Project[]>({
    queryKey: projectKeys.inOrganization(organizationId ?? ""),
    queryFn: () => unwrap(getProjectRepository().list(organizationId ?? "")),
    enabled: organizationId !== undefined,
  });
}

export function useCurrentProjectRole() {
  const project = useCurrentProject();
  const id = project.data?.id;
  return useQuery<ProjectRole | null>({
    queryKey: projectKeys.role(id ?? ""),
    queryFn: () => unwrap(getProjectRepository().roleOf(id ?? "")),
    enabled: id !== undefined,
  });
}

/** True while the role loads or fails, so a slow network never greys out the editor. */
export function useCanEdit(): boolean {
  const role = useCurrentProjectRole();
  if (role.isPending || role.isError) return true;
  return canEdit(role.data);
}

export const viewerTooltip = "You have view-only access to this project";

export function useProjectMembers(projectId: string | undefined) {
  return useQuery<ProjectMember[]>({
    queryKey: projectKeys.members(projectId ?? ""),
    queryFn: () => unwrap(getProjectRepository().members(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}

export function useProjectTeams(projectId: string | undefined) {
  return useQuery<ProjectTeamAccess[]>({
    queryKey: projectKeys.teams(projectId ?? ""),
    queryFn: () => unwrap(getProjectRepository().teams(projectId ?? "")),
    enabled: projectId !== undefined,
  });
}

export const refreshProjects = (organizationId: string) =>
  queryClient.invalidateQueries({ queryKey: projectKeys.inOrganization(organizationId) });
export const refreshCurrentProject = () => queryClient.invalidateQueries({ queryKey: projectKeys.current });
export const refreshProjectMembers = (projectId: string) =>
  queryClient.invalidateQueries({ queryKey: projectKeys.members(projectId) });
export const refreshProjectTeams = (projectId: string) =>
  queryClient.invalidateQueries({ queryKey: projectKeys.teams(projectId) });
export const refreshProjectRole = () => queryClient.invalidateQueries({ queryKey: ["project"] });

/** Asks again what the user may do in the open project (after focus returns, or a denied save). */
export const refreshCurrentProjectRole = () =>
  queryClient.invalidateQueries({ queryKey: ["project"], predicate: (q) => q.queryKey[2] === "role" });
