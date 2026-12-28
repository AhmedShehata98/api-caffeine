import type { Failure } from "../../../lib/failure";
import { validationFailure } from "../../../lib/failure";
import { fail, type Result } from "../../../lib/ipc/result";
import { validateName } from "../../../lib/names";
import { parseInviteToken } from "./inviteLink";
import type { AcceptedInvitation, InvitationPreview, Organization } from "./models";
import type { OrganizationRepository } from "./repository";

const pasteMessage = "Paste the invitation link you were sent.";

/** Business rules in front of the repository: validate first, then call. */
export class OrganizationService {
  constructor(private readonly repository: OrganizationRepository) {}

  create(name: string): Promise<Result<Organization>> {
    const valid = validateName(name, "Organization name");
    return valid.failure ? Promise.resolve(fail(valid.failure)) : this.repository.create(valid.name);
  }

  convertToCompany(id: string, name: string): Promise<Result<Organization>> {
    const valid = validateName(name, "Organization name");
    return valid.failure ? Promise.resolve(fail(valid.failure)) : this.repository.convertToCompany(id, valid.name);
  }

  softDelete(org: Organization, typedName: string): Promise<Result<void>> {
    if (typedName.trim() !== org.name) {
      return Promise.resolve(fail(validationFailure("Type the organization name exactly to confirm.")));
    }
    return this.repository.softDelete(org.id, typedName.trim());
  }

  preview(input: string): Promise<Result<InvitationPreview>> {
    const token = parseInviteToken(input);
    return token ? this.repository.previewInvitation(token) : Promise.resolve(fail(validationFailure(pasteMessage)));
  }

  accept(input: string): Promise<Result<AcceptedInvitation>> {
    const token = parseInviteToken(input);
    return token ? this.repository.acceptInvitation(token) : Promise.resolve(fail(validationFailure(pasteMessage)));
  }
}

/** The RPC reports why in `reason` (storage) or `code` (permission). */
export function invitationFailureMessage(failure: Failure): string {
  const code = failure.kind === "storage" ? failure.reason : failure.kind === "permission" ? failure.code : undefined;
  switch (code) {
    case "invitation_expired":
      return "Invitation expired";
    case "invitation_used":
      return "Invitation already used";
    default:
      return failure.message;
  }
}

export function invitationProblem(preview: Pick<InvitationPreview, "status">): string | null {
  switch (preview.status) {
    case "expired":
      return "Invitation expired";
    case "used":
      return "Invitation already used";
    default:
      return null;
  }
}
