import type { StreamStatus } from "../../../../lib/ipc/stream";
import { closeMeaning } from "../../constants/closeCodes";
import { useSessionClock } from "../../hooks/useSessionClock";
import { isOpen, markOfSession, type Session } from "../../store/sessions";
import { StatusMark } from "../StatusMark";
import { stateTone } from "../stateTone";

export function closedLabel({ by, code, reason }: Extract<StreamStatus, { state: "closed" }>, other = "server"): string {
  const who = by === "user" ? "Closed" : `Closed by the ${other}`;
  if (code === null) return who;
  return `${who}: ${code}, ${closeMeaning(code)}${reason === "" ? "" : ` · ${reason}`}`;
}

export function statusLabel(session: Session | undefined): string {
  if (!session) return "Not connected";
  const { status } = session;
  switch (status.state) {
    case "connecting":
      return "Connecting";
    case "live": {
      if (session.protocol === "webrtc") return "Live";
      const { status: code, subprotocol } = status.handshake;
      const silent = status.unresponsive ? " · not answering pings" : "";
      return `Live · ${code}${subprotocol ? ` · ${subprotocol}` : ""}${silent}`;
    }
    case "reconnecting":
      return `Reconnecting, attempt ${status.attempt}`;
    case "closed":
      return closedLabel(status, session.protocol === "webrtc" ? "peer" : "server");
    case "lost":
      return "Connection lost";
    case "failed":
      return "Could not connect";
  }
}

/** How long the session has run, as `1:05`. */
function Clock({ session }: { session: Session }) {
  const elapsed = useSessionClock(session.startedAt, session.lastAt, isOpen(session.status));
  const seconds = Math.floor(elapsed / 1000);
  return (
    <span className="shrink-0 font-medium text-on-surface-variant tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

/** State and clock, then where the connection goes. */
export function SessionStatus({ session, target }: { session: Session | undefined; target: string | null }) {
  const mark = markOfSession(session);
  const label = statusLabel(session);
  return (
    <p className="flex min-w-0 items-center gap-1.5 px-2 text-xs font-semibold whitespace-nowrap">
      <StatusMark state={mark} />
      <span className={`truncate ${stateTone[mark]}`} title={label}>
        {label}
      </span>
      {session && session.number !== null ? <Clock session={session} /> : null}
      {target === null ? null : (
        <span className="min-w-0 truncate font-mono font-normal text-on-surface-variant @max-[1080px]:hidden">{target}</span>
      )}
    </p>
  );
}
