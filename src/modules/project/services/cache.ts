import { queryClient } from "../../../lib/query";

export const projectKeys = {
  current: ["project", "current"] as const,
  inOrganization: (organizationId: string) => ["projects", organizationId] as const,
  role: (projectId: string) => ["project", projectId, "role"] as const,
  members: (projectId: string) => ["project", projectId, "members"] as const,
  teams: (projectId: string) => ["project", projectId, "teams"] as const,
};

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
