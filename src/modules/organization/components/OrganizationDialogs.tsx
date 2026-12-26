import { Copy } from "lucide-react";
import { useEffect, useState } from "react";

import type { Failure } from "../../../lib/failure";
import {
  Dialog,
  dangerButtonClass,
  filledButtonClass,
  outlinedButtonClass,
  textButtonClass,
} from "../../../components/dialog/Dialog";
import { errorTextClass } from "../../../components/forms";
import { NoticeBanner } from "../../../components/NoticeBanner";
import { useToasts } from "../../../components/toast/toast";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { SelectField, TextField } from "../../../components/TextField";
import { copyText } from "../../../components/copy";
import { failureMessage } from "../../../lib/query";
import { confirmProjectSwitch } from "../../../lib/workspace";
import { useDialogValue } from "../../../components/dialog/useDialogValue";
import { organizationController } from "../services/controller";
import { useOrganizationDialogs } from "../store/dialogs";
import { reportResult } from "../services/flows";
import { invitationLink, type CreatedInvitation, type InvitationPreview, type Organization } from "../services/models";
import { useDeletedOrganizations } from "../hooks/useDeletedOrganizations";
import { invitationFailureMessage, invitationProblem } from "../services/service";

const day = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const capitalize = (s: string) => (s === "" ? s : s.charAt(0).toUpperCase() + s.slice(1));

/** Renders whichever organization dialog `useOrganizationDialogs` says is open. */
export function OrganizationDialogHost() {
  const dialog = useDialogValue(useOrganizationDialogs((s) => s.open));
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
      <div className="mt-4">
        <TextField
          label={`Type "${org.name}" to confirm`}
          autoFocus
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </div>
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
        <LoadingView label="Loading organizations…" />
      ) : deleted.isError ? (
        <ErrorView message={failureMessage(deleted.error)} onRetry={() => void deleted.refetch()} />
      ) : deleted.data.length === 0 ? (
        <p className="text-sm text-on-surface-variant">Nothing to restore.</p>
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
          <button
            type="button"
            className={outlinedButtonClass}
            onClick={() => void copyText(invitationLink(created), "Link copied")}
          >
            <Copy size={16} aria-hidden /> Copy link
          </button>
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          {roles.length > 1 ? (
            <SelectField label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {capitalize(r)}
                </option>
              ))}
            </SelectField>
          ) : null}
          <SelectField label="Link expires after" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {expiryOptions.map((o) => (
              <option key={o.days} value={o.days}>
                {o.label}
              </option>
            ))}
          </SelectField>
          <p>The link works once, for anyone who logs in to API Caffeine.</p>
          {failure ? (
            <p role="alert" className={errorTextClass}>
              {failure.message}
            </p>
          ) : null}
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
            <button
              type="button"
              className={filledButtonClass}
              disabled={busy || problem !== null}
              onClick={() => void join()}
            >
              Join
            </button>
          )}
        </>
      }
    >
      <TextField
        label="Invitation link"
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
      />
      {preview ? (
        <p className="mt-4 rounded-card border border-outline-variant bg-surface-container p-3 text-sm">
          {previewText(preview)}
        </p>
      ) : null}
      {(problem ?? error) ? (
        <div className="mt-3">
          <NoticeBanner tone="danger" message={problem ?? error ?? ""} />
        </div>
      ) : null}
    </Dialog>
  );
}
