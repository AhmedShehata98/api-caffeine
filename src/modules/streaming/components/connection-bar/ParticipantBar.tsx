import { smallTextButtonClass } from "../../../../components/buttons";
import { join, leave } from "../../services/connect";
import { problemText } from "../../services/problemText";
import { isOpen, markOfSession, type Session } from "../../store/sessions";
import { StatusMark } from "../StatusMark";
import { PersonMark } from "../traffic/PersonMark";
import { statusLabel } from "./SessionStatus";

/** Where each participant stands, with its own way out and back in. */
export function ParticipantBar({ connectionId, names, session }: { connectionId: string; names: string[]; session: Session }) {
  // Joining again needs a session that someone still holds open.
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
            <PersonMark index={i} />
            <span className="max-w-32 truncate font-medium">{name}</span>
            <StatusMark state={markOfSession(one)} />
            <span className="max-w-80 truncate" title={problem?.message}>
              {problem ? problemText(problem).title : statusLabel(one)}
            </span>
            {isOpen(status) ? (
              <button type="button" className={smallTextButtonClass} onClick={() => void leave(connectionId, i)}>
                Disconnect {name}
              </button>
            ) : running ? (
              <button type="button" className={smallTextButtonClass} onClick={() => void join(connectionId, i)}>
                Connect {name} again
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
