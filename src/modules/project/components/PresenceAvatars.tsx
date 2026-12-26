import { useSession } from "../../auth/auth";
import { Tooltip } from "../../../components/Tooltip";
import type { PresenceUser } from "../../../lib/realtime/projectRealtime";
import { useProjectPresence } from "../services/realtime";

const maxShown = 4;

/** Small avatars of the other people in the open project; nothing when you are alone. */
export function PresenceAvatars() {
  const me = useSession()?.id;
  const others = useProjectPresence((s) => s.users).filter((u) => u.userId !== me);
  if (others.length === 0) return null;
  const shown = others.slice(0, maxShown);
  const extra = others.length - shown.length;
  return (
    <div
      role="group"
      aria-label={`${others.length} other ${others.length === 1 ? "person" : "people"} in this project`}
      className="mr-2 flex items-center"
    >
      {shown.map((user) => (
        <PresenceAvatar key={user.userId} user={user} />
      ))}
      {extra > 0 ? <span className="ml-1 text-label-s">+{extra}</span> : null}
    </div>
  );
}

function PresenceAvatar({ user }: { user: PresenceUser }) {
  const name = user.name === "" ? "Someone" : user.name;
  return (
    <Tooltip text={user.item === null ? name : `${name} · editing ${user.item}`}>
      <span className="ml-0.5 inline-flex h-6 w-6 items-center justify-center overflow-hidden rounded-full bg-surface-highest text-label-s text-on-surface">
        {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" /> : name.charAt(0).toUpperCase()}
      </span>
    </Tooltip>
  );
}
