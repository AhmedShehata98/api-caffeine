import { Building2, Trash2 } from "lucide-react";

import { filledButtonClass, outlinedButtonClass } from "../../../components/dialog/Dialog";
import { useOrganizationDialogs } from "../store/dialogs";
import { startConvertOrganization } from "../services/flows";
import type { OrganizationMembership } from "../services/models";

export function OrganizationOverview({ membership }: { membership: OrganizationMembership }) {
  const org = membership.organization;
  const isOwner = membership.role === "owner";
  return (
    <div className="space-y-2 p-6">
      <h2 className="font-headline text-title-l">{org.name}</h2>
      <p className="text-sm text-on-surface-variant">
        {org.type === "personal" ? "Personal" : "Company"} organization · you are {membership.role}
      </p>
      {org.type === "personal" ? (
        <div className="space-y-2 pt-6">
          <h3 className="text-title-m">Work with others</h3>
          <p className="max-w-2xl text-sm">
            A personal organization has one project and no members. Convert it to a company organization to invite people, create
            teams and add projects. This cannot be undone.
          </p>
          <button
            type="button"
            disabled={!isOwner}
            className={`${filledButtonClass} mt-2`}
            onClick={() => void startConvertOrganization(org)}
          >
            <Building2 size={18} aria-hidden /> Convert to company
          </button>
        </div>
      ) : isOwner ? (
        <div className="space-y-2 pt-6">
          <h3 className="text-title-m">Danger zone</h3>
          <p className="max-w-2xl text-sm">
            Deleting hides the organization and its projects for everyone. You can restore it for 30 days.
          </p>
          <button
            type="button"
            className={`${outlinedButtonClass} mt-2 text-error!`}
            onClick={() => useOrganizationDialogs.getState().show({ kind: "delete", org })}
          >
            <Trash2 size={18} aria-hidden /> Delete organization…
          </button>
        </div>
      ) : null}
    </div>
  );
}
