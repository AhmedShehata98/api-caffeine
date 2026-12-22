/** Public interface of the project module. Other modules import only this file. */
export type { Project, ProjectMember, ProjectRole, ProjectTeamAccess } from "./models";
export { canEdit } from "./models";
export { useProjectSelection } from "./selection";
export {
  useCurrentProject,
  useOrganizationProjects,
  useCurrentProjectRole,
  useCanEdit,
  useProjectMembers,
  useProjectTeams,
  viewerTooltip,
} from "./queries";
export { projectController } from "./controller";
export { ProjectSwitcher } from "./ProjectSwitcher";
export { ProjectRoleBanner } from "./ProjectRoleBanner";
export { ProjectsPanel } from "./ProjectsPanel";
export { PresenceAvatars } from "./PresenceAvatars";
export { ProjectLiveHost } from "./ProjectLiveHost";
export { subscribeProjectChanges, setOpenItem, useProjectPresence } from "./realtime";
export type { PresenceUser, ProjectChange } from "../../lib/realtime/projectRealtime";
export { refreshCurrentProjectRole } from "./queries";
