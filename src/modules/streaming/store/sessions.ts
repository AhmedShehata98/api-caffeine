import { create } from "zustand";

import type { StreamPeer, StreamStatus } from "../../../lib/ipc/stream";
import type { ConnectionDraft, StreamMark, StreamProtocol } from "../services/models";
import type { ScriptStep } from "../services/script";

/** A connection that was connected in this window: live, or ended with its messages kept. */
export interface Session {
  /** Tells the events of one Connect from those of an earlier one. */
  attempt: number;
  projectId: string;
  protocol: StreamProtocol;
  name: string;
  /** The number Rust gave it; `null` until it answered. */
  number: number | null;
  /** The connection as a whole, from the participants' states. */
  status: StreamStatus;
  /** One for each participant; a connection without them has one. */
  statuses: StreamStatus[];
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
  /** What was sent, to run again. */
  steps: ScriptStep[];
  /** When the session was first live, or last sent; `null` before. */
  steppedAt: number | null;
  /** WebRTC only: how the way to the other side stands. */
  peer: StreamPeer | null;
  /** Its numbers, one for each report. */
  samples: PeerSample[];
}

export interface PeerSample {
  at: number;
  rttMs: number | null;
  sent: number;
  received: number;
}

export const useStreamSessions = create<{ sessions: Record<string, Session> }>(() => ({ sessions: {} }));

export const isOpen = (status: StreamStatus): boolean =>
  status.state === "connecting" || status.state === "live" || status.state === "reconnecting";

/** Live while anyone is; otherwise what still tries, then what went wrong. */
export function overallStatus(statuses: StreamStatus[]): StreamStatus {
  const live = statuses.filter((s) => s.state === "live");
  const of = (state: StreamStatus["state"]) => statuses.find((s) => s.state === state);
  return (
    live.find((s) => s.state === "live" && s.unresponsive) ??
    live[0] ??
    of("connecting") ??
    of("reconnecting") ??
    of("failed") ??
    of("lost") ??
    statuses[0] ?? { state: "connecting" }
  );
}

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
