import { useEffect, useState } from "react";

import type { StreamStatus } from "../../../../lib/ipc/stream";
import { closeMeaning } from "../../constants/closeCodes";

import { markOfSession, type Session } from "../../store/sessions";
import { StatusMark } from "../StatusMark";

function closedLabel({ by, code, reason }: Extract<StreamStatus, { state: "closed" }>): string {
  const who = by === "user" ? "Closed" : "Closed by the server";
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
      const { status: code, subprotocol } = status.handshake;
      const silent = status.unresponsive ? " · not answering pings" : "";
      return `Live · ${code}${subprotocol ? ` · ${subprotocol}` : ""}${silent}`;
    }
    case "reconnecting":
      return `Reconnecting, attempt ${status.attempt}`;
    case "closed":
      return closedLabel(status);
    case "lost":
      return "Connection lost";
    case "failed":
      return "Could not connect";
  }
}

/** Seconds since something last arrived, once that is longer than the notice asks for. */
function useSilence(session: Session | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  const live = session?.status.state === "live";
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (!session || !live) return null;
  const seconds = Math.floor((now - session.lastAt) / 1000);
  return seconds >= session.applied.silenceSeconds ? seconds : null;
}

/** State, what was received and sent, and a long silence. */
export function SessionStatus({ session }: { session: Session | undefined }) {
  const silence = useSilence(session);
  return (
    <p className="flex min-w-0 shrink items-center gap-2 text-xs whitespace-nowrap">
      <StatusMark state={markOfSession(session)} />
      <span className="truncate">{statusLabel(session)}</span>
      {session && session.head > 0 ? (
        <span className="truncate text-on-surface-variant">
          {session.received} received · {session.sent} sent
        </span>
      ) : null}
      {silence === null ? null : <span className="truncate text-status-4xx">Nothing received for {silence} s</span>}
    </p>
  );
}
