import { EllipsisVertical, KeyRound, UserMinus, UserPlus, Users } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { failureMessage } from "../../../lib/query";
import { askConfirm } from "../../../components/dialog/dialogs";
import { filledButtonClass } from "../../../components/dialog/Dialog";
import { selectClass } from "../../../components/forms";
import { IconButton } from "../../../components/IconButton";
import { menuContentClass, menuDangerClass, menuItemClass } from "../../../components/menu";
import { PersonAvatar } from "../../../components/PersonAvatar";
import { RolePill, SectionCard } from "../../../components/SectionCard";
import { EmptyView, ErrorView, LoadingView } from "../../../components/StateView";
import { useSession } from "../../auth/auth";
import { organizationController } from "../services/controller";
import { showInviteDialog } from "../store/dialogs";
import { reportResult } from "../services/flows";
import {
  isAdminRole,
  memberDisplayName,
  type OrganizationMember,
  type OrganizationMembership,
  type OrganizationRole,
} from "../services/models";
import { useOrganizationMembers } from "../hooks/useOrganizationMembers";

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function MembersPanel({ membership }: { membership: OrganizationMembership }) {
  const org = membership.organization;
  const me = useSession()?.id;
  const members = useOrganizationMembers(org.id);
  const isOwner = membership.role === "owner";
  const isAdmin = isAdminRole(membership.role);

  if (org.type === "personal") {
    return (
      <EmptyView
        icon={Users}
        message="A personal organization has no members. Convert it to a company organization on the Overview tab to invite people."
      />
    );
  }
  if (members.isPending) return <LoadingView label="Loading members…" />;
  if (members.isError)
    return <ErrorView message={failureMessage(members.error)} onRetry={() => void members.refetch()} />;

  return (
    <div className="p-6">
      <SectionCard
        title="Members"
        count={members.data.length}
        footer="Owner and admins can invite. Only the owner can transfer ownership."
        action={
          <button
            type="button"
            disabled={!isAdmin}
            className={filledButtonClass}
            onClick={() =>
              showInviteDialog({ organizationId: org.id, title: `Invite to ${org.name}`, roles: ["member"] })
            }
          >
            <UserPlus size={18} aria-hidden /> Invite
          </button>
        }
      >
        <ul className="py-2">
          {members.data.map((m) => (
            <MemberRow
              key={m.userId}
              member={m}
              organizationId={org.id}
              isMe={m.userId === me}
              canManage={isAdmin && m.role !== "owner" && m.userId !== me}
              canTransfer={isOwner && m.userId !== me}
            />
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}

interface RowProps {
  member: OrganizationMember;
  organizationId: string;
  isMe: boolean;
  canManage: boolean;
  canTransfer: boolean;
}

function MemberRow({ member, organizationId, isMe, canManage, canTransfer }: RowProps) {
  const name = memberDisplayName(member);

  async function remove() {
    const ok = await askConfirm({
      title: `Remove ${name}?`,
      message: "They lose access to every project in this organization.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (ok) reportResult(await organizationController.removeMember(organizationId, member.userId));
  }

  async function transfer() {
    const ok = await askConfirm({
      title: `Make ${name} the owner?`,
      message: "You become an admin. Only the new owner can delete the organization.",
      confirmLabel: "Transfer ownership",
      destructive: true,
    });
    if (ok) reportResult(await organizationController.transferOwnership(organizationId, member.userId));
  }

  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <PersonAvatar name={name} seed={member.userId} imageUrl={member.avatarUrl} />
      <div className="flex min-w-0 flex-1 items-baseline gap-3">
        <span className="truncate font-semibold">{isMe ? `${name} (you)` : name}</span>
        <span className="truncate font-mono text-xs text-on-surface-variant">{member.email ?? ""}</span>
      </div>
      {canManage ? (
        <select
          aria-label={`Role of ${name}`}
          className={selectClass}
          value={member.role}
          onChange={(e) => {
            const role: OrganizationRole = e.target.value === "admin" ? "admin" : "member";
            if (role !== member.role)
              void organizationController.changeRole(organizationId, member.userId, role).then(reportResult);
          }}
        >
          <option value="admin">Admin</option>
          <option value="member">Member</option>
        </select>
      ) : (
        <RolePill highlight={member.role === "owner"}>{capitalize(member.role)}</RolePill>
      )}
      {canManage || canTransfer ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton icon={EllipsisVertical} label={`Actions for ${name}`} tooltip={null} size="dense" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" className={menuContentClass}>
              {canTransfer ? (
                <DropdownMenu.Item className={menuItemClass} onSelect={() => void transfer()}>
                  <KeyRound size={18} aria-hidden /> Transfer ownership…
                </DropdownMenu.Item>
              ) : null}
              {canManage ? (
                <DropdownMenu.Item className={`${menuItemClass} ${menuDangerClass}`} onSelect={() => void remove()}>
                  <UserMinus size={18} aria-hidden /> Remove
                </DropdownMenu.Item>
              ) : null}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
    </li>
  );
}
