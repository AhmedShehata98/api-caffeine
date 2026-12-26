import type { Result } from "../../../lib/ipc/result";
import { confirmProjectSwitch, selectProject } from "../../../lib/workspace";
import { getOrganizationRepository, getOrganizationService } from "./instance";
import type {
  AcceptedInvitation,
  CreatedInvitation,
  InvitationPreview,
  Organization,
  OrganizationRole,
} from "./models";
import { refreshOrganizationMembers, refreshOrganizations } from "./cache";
import { useOrganizationSelection } from "../store/selection";

const repository = getOrganizationRepository;
const service = getOrganizationService;

async function open(organizationId: string): Promise<void> {
  await useOrganizationSelection.getState().select(organizationId);
}

/** Changes that touch the list, the selection and the open project. Port of `OrganizationController`. */
export const organizationController = {
  /** Opens another organization (and its default project) once tabs allow leaving. */
  async switchTo(organizationId: string): Promise<boolean> {
    if (!(await confirmProjectSwitch())) return false;
    await open(organizationId);
    await selectProject(null);
    return true;
  },

  async create(name: string): Promise<Result<Organization>> {
    const result = await service().create(name);
    if (result.ok) {
      await refreshOrganizations();
      await open(result.value.id);
      await selectProject(null);
    }
    return result;
  },

  async convertToCompany(id: string, name: string): Promise<Result<Organization>> {
    const result = await service().convertToCompany(id, name);
    if (result.ok) await refreshOrganizations();
    return result;
  },

  async softDelete(org: Organization, typedName: string): Promise<Result<void>> {
    const result = await service().softDelete(org, typedName);
    if (result.ok) {
      await useOrganizationSelection.getState().select(null);
      await refreshOrganizations();
    }
    return result;
  },

  async restore(id: string): Promise<Result<Organization>> {
    const result = await repository().restore(id);
    if (result.ok) await refreshOrganizations();
    return result;
  },

  async removeMember(orgId: string, userId: string): Promise<Result<void>> {
    const result = await repository().removeMember(orgId, userId);
    if (result.ok) await refreshOrganizationMembers(orgId);
    return result;
  },

  async changeRole(orgId: string, userId: string, role: OrganizationRole): Promise<Result<void>> {
    const result = await repository().changeMemberRole(orgId, userId, role);
    if (result.ok) await refreshOrganizationMembers(orgId);
    return result;
  },

  async transferOwnership(orgId: string, userId: string): Promise<Result<void>> {
    const result = await repository().transferOwnership(orgId, userId);
    if (result.ok) await Promise.all([refreshOrganizationMembers(orgId), refreshOrganizations()]);
    return result;
  },

  invite(input: {
    organizationId: string;
    projectId?: string | null;
    teamId?: string | null;
    role: string;
    validDays?: number;
  }): Promise<Result<CreatedInvitation>> {
    return repository().createInvitation(input);
  },

  preview(input: string): Promise<Result<InvitationPreview>> {
    return service().preview(input);
  },

  /** Joining opens the organization and the invited project. The dialog asks tabs first. */
  async accept(input: string): Promise<Result<AcceptedInvitation>> {
    const result = await service().accept(input);
    if (result.ok) {
      await refreshOrganizations();
      await open(result.value.organizationId);
      await selectProject(result.value.projectId);
    }
    return result;
  },
};
