import { Avatar } from "../Avatar";
import { problemText } from "../../services/problemText";
import { isOpen, markOfSession, type Session } from "../../store/sessions";
import { StatusMark } from "../StatusMark";
import { ParticipantButton } from "./ParticipantButton";
import { statusLabel } from "./SessionStatus";

/** Where each participant stands, with its own way out and back in. */
export function ParticipantBar({ connectionId, names, session }: { connectionId: string; names: string[]; session: Session }) {
  const running = isOpen(session.status);
  return (
    <ul aria-label="Participants" className="flex shrink-0 flex-wrap gap-x-6 gap-y-1 border-b border-outline-variant px-3 py-1">
      {session.statuses.map((status, i) => {
        const one = { ...session, status };
        const name = names[i] ?? `User ${i + 1}`;
        const problem = status.state === "failed" || status.state === "lost" ? status.problem : null;
        return (
          // Told apart by place, as their sockets are.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={i} className="flex min-w-0 items-center gap-2 text-xs whitespace-nowrap">
            <Avatar name={name} index={i} size={20} />
            <span className="max-w-32 truncate font-medium">{name}</span>
            <StatusMark state={markOfSession(one)} />
            <span className="max-w-80 truncate" title={problem?.message}>
              {problem ? problemText(problem).title : statusLabel(one)}
            </span>
            <ParticipantButton connectionId={connectionId} index={i} name={name} status={status} running={running} />
          </li>
        );
      })}
    </ul>
  );
}
