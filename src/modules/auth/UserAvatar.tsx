import { useState } from "react";

import { PersonAvatar } from "../../components/PersonAvatar";
import { Tooltip } from "../../components/Tooltip";
import { AccountDialog } from "./AccountDialog";
import { userLabel } from "./models";
import { useSession } from "./session";

/** The signed-in user's picture or initial, for the nav rail. Clicking it opens the Account dialog. */
export function UserAvatar() {
  const user = useSession();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  const label = userLabel(user);
  return (
    <>
      <Tooltip text={label ?? "Account"}>
        <button
          type="button"
          aria-label={label ?? "Account"}
          onClick={() => setOpen(true)}
          className="state-layer rounded-full p-1"
        >
          <PersonAvatar name={label ?? ""} seed={user.id} imageUrl={user.avatarUrl} radius={16} />
        </button>
      </Tooltip>
      <AccountDialog user={user} open={open} onOpenChange={setOpen} />
    </>
  );
}
