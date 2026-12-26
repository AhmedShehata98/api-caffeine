/** Public interface of the team module. Other modules import only this file. */
export type { Team, TeamMember, TeamRole } from "./services/models";
export { useOrganizationTeams, useTeamMembers } from "./services/cache";
export { teamController } from "./services/controller";
export { TeamsPanel } from "./components/TeamsPanel";
