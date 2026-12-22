import { Copy } from "lucide-react";
import { useEffect, useState } from "react";

import type { Failure } from "../../lib/failure";
import { Dialog, dangerButtonClass, filledButtonClass, outlinedButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { errorTextClass, fieldClass, selectClass } from "../../lib/ui/forms";
import { NoticeBanner } from "../../lib/ui/NoticeBanner";
import { showFailure, useToasts } from "../../lib/ui/toast";
import { failureMessage } from "../../lib/query";
import { confirmProjectSwitch } from "../../lib/workspace";
import { organizationController } from "./controller";
import { useOrganizationDialogs } from "./dialogs";
import { reportResult } from "./flows";
import { invitationLink, type CreatedInvitation, type InvitationPreview, type Organization } from "./models";
import { useDeletedOrganizations } from "./queries";
import { invitationFailureMessage, invitationProblem } from "./service";

const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
async function copyLink(link: string) {
  try {
    await navigator.clipboard.writeText(link);
    useToasts.getState().show("Link copied");
  } catch {
    showFailure({ kind: "unexpected", message: "Could not copy the link." });
  }
}

const capitalize = (s: string) => (s === "" ? s : s.charAt(0).toUpperCase() + s.slice(1));

/** Renders whichever organization dialog `useOrganizationDialogs` says is open. */
export function OrganizationDialogHost() {
  const dialog = useOrganizationDialogs((s) => s.open);
  const close = useOrganizationDialogs((s) => s.close);
  if (!dialog) return null;
  switch (dialog.kind) {
    case "delete":
      return <DeleteOrganizationDialog org={dialog.org} onClose={close} />;
    case "deleted":
      return <DeletedOrganizationsDialog onClose={close} />;
    case "invite":
      return <CreateInvitationDialog {...dialog} onClose={close} />;
    case "join":
      return <JoinInvitationDialog initialLink={dialog.initialLink} onClose={close} />;
  }
}

function DeleteOrganizationDialog({ org, onClose }: { org: Organization; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const matches = typed.trim() === org.name;
  async function remove() {
    setBusy(true);
    reportResult(await organizationController.softDelete(org, typed));
    onClose();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !busy && onClose()}
      title={`Delete "${org.name}"?`}
      width={420}
      actions={
        <>
          <button type="button" className={textButtonClass} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={dangerButtonClass} disabled={!matches || busy} onClick={() => void remove()}>
            Delete organization
          </button>
        </>
      }
    >
      <NoticeBanner
        tone="danger"
        message="This hides the organization for 30 days, then deletes it permanently. You can restore it until then."
      />
      <label className="mt-4 block text-sm">
        <span className="text-on-surface-variant">Type "{org.name}" to confirm</span>
        <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className={`${fieldClass} mt-1`} />
      </label>
    </Dialog>
  );
}

function DeletedOrganizationsDialog({ onClose }: { onClose: () => void }) {
  const deleted = useDeletedOrganizations();
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Deleted organizations"
      width={420}
      actions={
        <button type="button" className={textButtonClass} onClick={onClose}>
          Close
        </button>
      }
    >
      {deleted.isPending ? (
        <p className="text-sm text-on-surface-variant">Loading…</p>
      ) : deleted.isError ? (
        <p className={errorTextClass}>{failureMessage(deleted.error)}</p>
      ) : deleted.data.length === 0 ? (
        <p className="text-sm">Nothing to restore.</p>
      ) : (
        <ul>
          {deleted.data.map((org) => (
            <li key={org.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{org.name}</div>
                {org.deletedAt ? (
                  <div className="truncate text-xs text-on-surface-variant">
                    Deleted {day(org.deletedAt)} · restorable for 30 days
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className={textButtonClass}
                onClick={() => void organizationController.restore(org.id).then(reportResult)}
              >
                Restore
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

interface InviteProps {
  organizationId: string;
  projectId?: string;
  teamId?: string;
  title: string;
  roles: string[];
  onClose: () => void;
}

const expiryOptions = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

function CreateInvitationDialog({ organizationId, projectId, teamId, title, roles, onClose }: InviteProps) {
  const [role, setRole] = useState(roles[0] ?? "member");
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function create() {
    setBusy(true);
    setFailure(null);
    const result = await organizationController.invite({ organizationId, projectId, teamId, role, validDays: days });
    setBusy(false);
    if (result.ok) setCreated(result.value);
    else setFailure(result.failure);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={title}
      width={420}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={onClose}>
            {created ? "Done" : "Cancel"}
          </button>
          {created ? null : (
            <button type="button" className={filledButtonClass} disabled={busy} onClick={() => void create()}>
              Create link
            </button>
          )}
        </>
      }
    >
      {created ? (
        <div className="space-y-3 text-sm">
          <p>Share this link. It is shown only once.</p>
          <p className="font-mono text-xs break-all select-text">{invitationLink(created)}</p>
          <p>Expires {day(created.expiresAt)}</p>
          <button type="button" className={`${outlinedButtonClass} gap-2`} onClick={() => void copyLink(invitationLink(created))}>
            <Copy size={16} aria-hidden /> Copy link
          </button>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          {roles.length > 1 ? (
            <label className="block">
              <span className="text-on-surface-variant">Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value)} className={`${selectClass} mt-1 block h-10 w-full`}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {capitalize(r)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="block">
            <span className="text-on-surface-variant">Link expires after</span>
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className={`${selectClass} mt-1 block h-10 w-full`}
            >
              {expiryOptions.map((o) => (
                <option key={o.days} value={o.days}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <p>The link works once, for anyone who logs in to API Caffeine.</p>
          {failure ? <p className={errorTextClass}>{failure.message}</p> : null}
        </div>
      )}
    </Dialog>
  );
}

function previewText(p: InvitationPreview): string {
  if (p.teamName) return `Join team "${p.teamName}" in ${p.organizationName} as ${p.role}`;
  if (p.projectName) return `Join project "${p.projectName}" in ${p.organizationName} as ${p.role}`;
  return `${p.organizationName} · ${capitalize(p.role)}`;
}

function JoinInvitationDialog({ initialLink, onClose }: { initialLink?: string; onClose: () => void }) {
  const [link, setLink] = useState(initialLink ?? "");
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A link that came from the OS is checked as soon as the dialog opens.
  const [busy, setBusy] = useState(initialLink !== undefined);

  useEffect(() => {
    if (initialLink === undefined) return undefined;
    let live = true;
    void organizationController.preview(initialLink).then((result) => {
      if (!live) return;
      setBusy(false);
      if (result.ok) setPreview(result.value);
      else setError(invitationFailureMessage(result.failure));
    });
    return () => {
      live = false;
    };
  }, [initialLink]);

  async function check() {
    setBusy(true);
    setError(null);
    setPreview(null);
    const result = await organizationController.preview(link);
    setBusy(false);
    if (result.ok) setPreview(result.value);
    else setError(invitationFailureMessage(result.failure));
  }

  async function join() {
    if (!(await confirmProjectSwitch())) return;
    setBusy(true);
    setError(null);
    const result = await organizationController.accept(link);
    if (result.ok) {
      onClose();
      useToasts.getState().show("You joined the organization");
    } else {
      setBusy(false);
      setError(invitationFailureMessage(result.failure));
    }
  }

  const problem = preview ? invitationProblem(preview) : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Join with invitation link"
      width={420}
      actions={
        <>
          <button type="button" className={textButtonClass} onClick={onClose}>
            Cancel
          </button>
          {preview === null ? (
            <button
              type="button"
              className={filledButtonClass}
              disabled={busy || link.trim() === ""}
              onClick={() => void check()}
            >
              Check link
            </button>
          ) : (
            <button type="button" className={filledButtonClass} disabled={busy || problem !== null} onClick={() => void join()}>
              Join
            </button>
          )}
        </>
      }
    >
      <label className="block text-sm">
        <span className="text-on-surface-variant">Invitation link</span>
        <input
          autoFocus
          value={link}
          placeholder="api-caffeine://invite/…"
          onChange={(e) => {
            setLink(e.target.value);
            setPreview(null);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && link.trim() !== "" && preview === null) void check();
          }}
          className={`${fieldClass} mt-1`}
        />
      </label>
      {preview ? (
        <p className="mt-4 rounded-card border border-outline-variant bg-surface-container p-3 text-sm">{previewText(preview)}</p>
      ) : null}
      {problem ?? error ? (
        <div className="mt-3">
          <NoticeBanner tone="danger" message={problem ?? error ?? ""} />
        </div>
      ) : null}
    </Dialog>
  );
}
