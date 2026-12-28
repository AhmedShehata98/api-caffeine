import { Link as LinkIcon, Pencil, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";

import type { Result } from "../../../lib/ipc/result";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { Dialog, smallOutlinedButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { selectClass } from "../../../components/forms";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { IconButton } from "../../../components/IconButton";
import { confirmProjectSwitch } from "../../../lib/workspace";
import { useSession } from "../../auth/auth";
import { memberDisplayName, showInviteDialog, useOrganizationMembers } from "../../organization/organization";
import { useOrganizationTeams } from "../../team/team";
import { projectController } from "../services/controller";
import type { Project, ProjectRole } from "../services/models";
import { useProjectTeams } from "../hooks/useProjectTeams";
import { useProjectMembers } from "../hooks/useProjectMembers";

const report = (result: Result<unknown>) => {
  if (!result.ok) showFailure(result.failure);
};
const label = (role: ProjectRole) => (role === "editor" ? "Editor" : "Viewer");

function RoleMenu({
  role,
  name,
  onChange,
  onRemove,
}: {
  role: ProjectRole;
  name: string;
  onChange: (role: ProjectRole) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <select
        aria-label={`Role of ${name}`}
        className={selectClass}
        value={role}
        onChange={(e) => {
          const next: ProjectRole = e.target.value === "editor" ? "editor" : "viewer";
          if (next !== role) onChange(next);
        }}
      >
        <option value="editor">Editor</option>
        <option value="viewer">Viewer</option>
      </select>
      <IconButton icon={X} label={`Remove ${name}`} tooltip="Remove" size="dense" onClick={onRemove} />
    </div>
  );
}

interface Choice {
  id: string;
  name: string;
}

/** Who has access to a project. Admins edit it; everyone else reads it. */
export function ProjectSettingsDialog({
  project,
  canManage,
  onClose,
}: {
  project: Project;
  canManage: boolean;
  onClose: () => void;
}) {
  const me = useSession()?.id;
  const members = useProjectMembers(project.id).data ?? [];
  const teams = useProjectTeams(project.id).data ?? [];
  const orgMembers = useOrganizationMembers(project.organizationId);
  const orgTeams = useOrganizationTeams(project.organizationId);
  const [picker, setPicker] = useState<{ title: string; items: Choice[]; pick: (id: string) => void } | null>(null);

  function addPerson() {
    const taken = new Set(members.map((m) => m.userId));
    const items = (orgMembers.data ?? [])
      .filter((m) => !taken.has(m.userId))
      .map((m) => ({ id: m.userId, name: memberDisplayName(m) }));
    choose("Add person", items, (id) => void projectController.setMemberRole(project.id, id, "viewer").then(report));
  }

  function addTeam() {
    const taken = new Set(teams.map((t) => t.teamId));
    const items = (orgTeams.data ?? []).filter((t) => !taken.has(t.id)).map((t) => ({ id: t.id, name: t.name }));
    choose("Add team", items, (id) => void projectController.setTeamRole(project.id, id, "viewer").then(report));
  }

  function choose(title: string, items: Choice[], pick: (id: string) => void) {
    if (items.length === 0) useToasts.getState().show("Nobody left to add");
    else setPicker({ title, items, pick });
  }

  async function confirmRemove(name: string, message: string, remove: () => Promise<Result<unknown>>) {
    const ok = await askConfirm({ title: `Remove ${name}?`, message, confirmLabel: "Remove", destructive: true });
    if (ok) report(await remove());
  }

  async function rename() {
    const name = await askName({ title: "Rename project", confirmLabel: "Rename", label: "Project name", initialValue: project.name });
    if (name === null || name.trim() === project.name) return;
    report(await projectController.rename(project, name));
    onClose();
  }

  async function leave() {
    const ok = await askConfirm({
      title: `Leave "${project.name}"?`,
      message: "You lose your direct role. Team roles and organization admin access are not affected.",
      confirmLabel: "Leave",
      destructive: true,
    });
    if (!ok || !(await confirmProjectSwitch())) return;
    const result = await projectController.leave(project);
    report(result);
    if (result.ok) onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={project.name}
      width={480}
      actions={
        <>
          {members.some((m) => m.userId === me) ? (
            <button type="button" className={textButtonClass} onClick={() => void leave()}>
              Leave project
            </button>
          ) : null}
          <button type="button" className={textButtonClass} onClick={onClose}>
            Close
          </button>
        </>
      }
    >
      <div className="space-y-2 text-sm">
        <h3 className="text-title-s">People</h3>
        <ul>
          {members.map((m) => {
            const name = m.name ?? m.email ?? m.userId;
            return (
              <li key={m.userId} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 truncate">{m.userId === me ? `${name} (you)` : name}</span>
                {canManage ? (
                  <RoleMenu
                    role={m.role}
                    name={name}
                    onChange={(role) => void projectController.setMemberRole(project.id, m.userId, role).then(report)}
                    onRemove={() =>
                      void confirmRemove(name, "They lose their direct role on this project.", () =>
                        projectController.removeMember(project.id, m.userId),
                      )
                    }
                  />
                ) : (
                  <span>{label(m.role)}</span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-on-surface-variant">Organization owners and admins can open every project.</p>

        <h3 className="pt-3 text-title-s">Teams</h3>
        {teams.length === 0 ? <p>No team has a role on this project.</p> : null}
        <ul>
          {teams.map((t) => (
            <li key={t.teamId} className="flex items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate">{t.teamName}</span>
              {canManage ? (
                <RoleMenu
                  role={t.role}
                  name={t.teamName}
                  onChange={(role) => void projectController.setTeamRole(project.id, t.teamId, role).then(report)}
                  onRemove={() =>
                    void confirmRemove(t.teamName, "Its members lose the role this team gives them on this project.", () =>
                      projectController.removeTeam(project.id, t.teamId),
                    )
                  }
                />
              ) : (
                <span>{label(t.role)}</span>
              )}
            </li>
          ))}
        </ul>

        {canManage ? (
          <div className="flex flex-wrap gap-2 pt-3">
            <button type="button" className={smallOutlinedButtonClass} onClick={addPerson}>
              <UserPlus size={16} aria-hidden /> Add person
            </button>
            <button type="button" className={smallOutlinedButtonClass} onClick={addTeam}>
              <Users size={16} aria-hidden /> Add team
            </button>
            <button
              type="button"
              className={smallOutlinedButtonClass}
              onClick={() =>
                showInviteDialog({
                  organizationId: project.organizationId,
                  projectId: project.id,
                  title: `Invite to ${project.name}`,
                  roles: ["editor", "viewer"],
                })
              }
            >
              <LinkIcon size={16} aria-hidden /> Invite link
            </button>
            <button type="button" className={smallOutlinedButtonClass} onClick={() => void rename()}>
              <Pencil size={16} aria-hidden /> Rename
            </button>
          </div>
        ) : null}

        {picker ? (
          <ul aria-label={picker.title} className="overflow-hidden rounded-card border border-outline-variant">
            <li className="px-3 py-2 text-xs text-on-surface-variant">{picker.title}</li>
            {picker.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="state-layer min-h-10 w-full truncate px-3 py-2 text-left focus-visible:-outline-offset-2"
                  onClick={() => {
                    setPicker(null);
                    picker.pick(item.id);
                  }}
                >
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Dialog>
  );
}
