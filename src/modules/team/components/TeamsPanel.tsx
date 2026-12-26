import { ChevronDown, Link as LinkIcon, UserPlus, Users } from "lucide-react";
import { useState } from "react";

import { failureMessage } from "../../../lib/query";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { filledButtonClass, smallOutlinedButtonClass, smallTextButtonClass } from "../../../components/buttons";
import { selectClass } from "../../../components/forms";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { useSession } from "../../auth/auth";
import {
  isAdminRole,
  memberDisplayName,
  showInviteDialog,
  useOrganizationMembers,
  type OrganizationMember,
  type OrganizationMembership,
} from "../../organization/organization";
import { teamController } from "../services/controller";
import type { Result } from "../../../lib/ipc/result";
import type { Team, TeamMember, TeamRole } from "../services/models";
import { useTeamMembers } from "../hooks/useTeamMembers";
import { useOrganizationTeams } from "../hooks/useOrganizationTeams";

const report = (result: Result<unknown>) => {
  if (!result.ok) showFailure(result.failure);
};

export function TeamsPanel({ membership }: { membership: OrganizationMembership }) {
  const org = membership.organization;
  const teams = useOrganizationTeams(org.type === "personal" ? undefined : org.id);
  const isAdmin = isAdminRole(membership.role);

  if (org.type === "personal") {
    return (
      <EmptyView icon={Users} message="Teams need a company organization. Convert this one on the Overview tab first." />
    );
  }

  async function create() {
    const name = await askName({ title: "New team", confirmLabel: "Create", label: "Team name" });
    if (name !== null) report(await teamController.create(org.id, name));
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center px-6 py-4">
        <h2 className="flex-1 text-title-m">Teams</h2>
        <button type="button" disabled={!isAdmin} className={filledButtonClass} onClick={() => void create()}>
          New team
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {teams.isPending ? (
          <LoadingView label="Loading teams…" />
        ) : teams.isError ? (
          <ErrorView message={failureMessage(teams.error)} onRetry={() => void teams.refetch()} />
        ) : teams.data.length === 0 ? (
          <EmptyView icon={Users} message="No teams yet." />
        ) : (
          teams.data.map((team) => <TeamRow key={team.id} team={team} isAdmin={isAdmin} organizationId={org.id} />)
        )}
      </div>
    </div>
  );
}

function TeamRow({ team, isAdmin, organizationId }: { team: Team; isAdmin: boolean; organizationId: string }) {
  const [open, setOpen] = useState(false);
  const me = useSession()?.id;
  const members = useTeamMembers(team.id).data ?? [];
  const orgMembers = useOrganizationMembers(organizationId);
  const iAmLead = members.some((m) => m.userId === me && m.role === "lead");
  const canManage = isAdmin || iAmLead;

  async function addMember() {
    const taken = new Set(members.map((m) => m.userId));
    const candidates = (orgMembers.data ?? []).filter((m) => !taken.has(m.userId));
    if (candidates.length === 0) {
      useToasts.getState().show("Everyone in the organization is already in this team");
      return;
    }
    setPicking(candidates);
  }
  const [picking, setPicking] = useState<OrganizationMember[] | null>(null);

  async function rename() {
    const name = await askName({ title: "Rename team", confirmLabel: "Rename", label: "Team name", initialValue: team.name });
    if (name === null || name.trim() === team.name) return;
    report(await teamController.rename(team, name));
  }

  async function remove() {
    const ok = await askConfirm({
      title: `Delete "${team.name}"?`,
      message: "Its members keep their other access. The team loses its project roles.",
      confirmLabel: "Delete",
      destructive: true,
    });
    if (ok) report(await teamController.delete(team));
  }

  return (
    <section className="border-b border-outline-variant">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="state-layer flex w-full items-center gap-3 px-6 py-3 text-left focus-visible:-outline-offset-2"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-title-s">{team.name}</span>
          <span className="block text-xs text-on-surface-variant">
            {members.length} {members.length === 1 ? "member" : "members"}
          </span>
        </span>
        <ChevronDown size={18} aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div className="pb-3">
          <ul>
            {members.map((m) => (
              <TeamMemberRow key={m.userId} member={m} teamId={team.id} isAdmin={isAdmin} canManage={canManage} />
            ))}
          </ul>
          <div className="flex flex-wrap gap-2 px-6 pt-2">
            {canManage ? (
              <button type="button" className={smallOutlinedButtonClass} onClick={() => void addMember()}>
                <UserPlus size={16} aria-hidden /> Add member
              </button>
            ) : null}
            {canManage ? (
              <button
                type="button"
                className={smallOutlinedButtonClass}
                onClick={() =>
                  showInviteDialog({ organizationId, teamId: team.id, title: `Invite to ${team.name}`, roles: ["member", "lead"] })
                }
              >
                <LinkIcon size={16} aria-hidden /> Invite link
              </button>
            ) : null}
            {isAdmin ? (
              <button type="button" className={smallTextButtonClass} onClick={() => void rename()}>
                Rename
              </button>
            ) : null}
            {isAdmin ? (
              <button type="button" className={`${smallTextButtonClass} text-error!`} onClick={() => void remove()}>
                Delete
              </button>
            ) : null}
          </div>
          {picking ? (
            <ul aria-label="Add to team" className="mx-6 mt-2 overflow-hidden rounded-card border border-outline-variant">
              {picking.map((m) => (
                <li key={m.userId}>
                  <button
                    type="button"
                    className="state-layer min-h-10 w-full truncate px-3 py-2 text-left text-sm focus-visible:-outline-offset-2"
                    onClick={() => {
                      setPicking(null);
                      void teamController.setMemberRole(team.id, m.userId, "member").then(report);
                    }}
                  >
                    {memberDisplayName(m)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function TeamMemberRow({
  member,
  teamId,
  isAdmin,
  canManage,
}: {
  member: TeamMember;
  teamId: string;
  isAdmin: boolean;
  canManage: boolean;
}) {
  const name = member.name ?? member.email ?? member.userId;

  async function remove() {
    const ok = await askConfirm({
      title: `Remove ${name} from the team?`,
      message: "They lose the project roles this team gives them.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (ok) report(await teamController.removeMember(teamId, member.userId));
  }

  return (
    <li className="flex items-center gap-3 px-6 py-1.5 text-sm">
      <div className="min-w-0 flex-1">
        <div className="truncate">{name}</div>
        <div className="text-xs text-on-surface-variant">{member.role === "lead" ? "Lead" : "Member"}</div>
      </div>
      {canManage ? (
        <>
          {isAdmin ? (
            <select
              aria-label={`Role of ${name}`}
              className={selectClass}
              value={member.role}
              onChange={(e) => {
                const role: TeamRole = e.target.value === "lead" ? "lead" : "member";
                void teamController.setMemberRole(teamId, member.userId, role).then(report);
              }}
            >
              <option value="lead">Lead</option>
              <option value="member">Member</option>
            </select>
          ) : null}
          <button
            type="button"
            className={smallTextButtonClass}
            aria-label={`Remove from team, ${name}`}
            onClick={() => void remove()}
          >
            Remove from team
          </button>
        </>
      ) : null}
    </li>
  );
}
