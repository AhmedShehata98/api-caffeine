/** Public interface of the project module. Other modules import only this file. */
export type { Project, ProjectMember, ProjectRole, ProjectTeamAccess } from "./services/models";
export { canEdit } from "./services/models";
export { useProjectSelection } from "./store/selection";
export {
  useCurrentProject,
  useOrganizationProjects,
  useCurrentProjectRole,
  useCanEdit,
  useProjectMembers,
  useProjectTeams,
  viewerTooltip,
} from "./services/cache";
export { projectController } from "./services/controller";
export { ProjectSwitcher } from "./components/ProjectSwitcher";
export { ProjectRoleBanner } from "./components/ProjectRoleBanner";
export { ProjectsPanel } from "./components/ProjectsPanel";
export { PresenceAvatars } from "./components/PresenceAvatars";
export { ProjectLiveHost } from "./components/ProjectLiveHost";
export { subscribeProjectChanges, setOpenItem, useProjectPresence } from "./services/realtime";
export type { PresenceUser, ProjectChange } from "../../lib/realtime/projectRealtime";
export { refreshCurrentProjectRole } from "./services/cache";
