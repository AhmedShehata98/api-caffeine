import { create } from "zustand";

import type { StreamStatus } from "../../../lib/ipc/stream";
import type { ConnectionDraft, StreamMark, StreamProtocol } from "../services/models";

/** A connection that was connected in this window: live, or ended with its messages kept. */
export interface Session {
  /** Tells the events of one Connect from those of an earlier one. */
  attempt: number;
  projectId: string;
  protocol: StreamProtocol;
  name: string;
  /** The number Rust gave it; `null` until it answered. */
  number: number | null;
  status: StreamStatus;
  head: number;
  sent: number;
  received: number;
  /** When something last arrived. */
  lastAt: number;
  /** When Connect was pressed, which is close to where the rows' clock starts. */
  startedAt: number;
  /** What was connected, to tell whether it has changed since. */
  applied: ConnectionDraft;
  saved: boolean;
}

export const useStreamSessions = create<{ sessions: Record<string, Session> }>(() => ({ sessions: {} }));

export const isOpen = (status: StreamStatus): boolean =>
  status.state === "connecting" || status.state === "live" || status.state === "reconnecting";

export const liveStreamCount = (): number =>
  Object.values(useStreamSessions.getState().sessions).filter((s) => isOpen(s.status)).length;

export function markOfSession(session: Session | undefined): StreamMark {
  if (!session) return "idle";
  const { state } = session.status;
  if (state === "live") return "live";
  if (state === "connecting") return "connecting";
  if (state === "reconnecting") return "reconnecting";
  return state === "closed" ? "idle" : "failed";
}
