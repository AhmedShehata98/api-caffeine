import { confirmAccountChange } from "../../../lib/workspace";
import { useState } from "react";

import { Dialog, filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { PersonAvatar } from "../../../components/PersonAvatar";
import { showFailure } from "../../../components/toast/toast";
import { userLabel, type AuthUser } from "../services/models";
import { useSessionStore } from "../hooks/useSessionStore";

interface Props {
  user: AuthUser;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Picture, full name, email and Sign out. */
export function AccountDialog({ user, open, onOpenChange }: Props) {
  const signOut = useSessionStore((s) => s.signOut);
  const [busy, setBusy] = useState(false);
  const label = userLabel(user) ?? "Signed in";
  const email = user.email;

  async function doSignOut() {
    setBusy(true);
    if (!(await confirmAccountChange())) {
      setBusy(false);
      return;
    }
    const result = await signOut();
    if (result.ok) {
      onOpenChange(false);
      return;
    }
    setBusy(false);
    showFailure(result.failure);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Account"
      width={420}
      actions={
        <>
          <button type="button" className={textButtonClass} disabled={busy} onClick={() => onOpenChange(false)}>
            Close
          </button>
          <button type="button" className={filledButtonClass} disabled={busy} onClick={() => void doSignOut()}>
            Sign out
          </button>
        </>
      }
    >
      <div className="flex items-center gap-4">
        <PersonAvatar name={label} seed={user.id} imageUrl={user.avatarUrl} radius={28} />
        <div className="min-w-0">
          <p className="truncate text-title-m">{label}</p>
          {email && email !== label ? <p className="truncate text-on-surface-variant">{email}</p> : null}
        </div>
      </div>
    </Dialog>
  );
}
