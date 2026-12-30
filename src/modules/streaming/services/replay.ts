import { showFailure, useToasts } from "../../../components/toast/toast";
import { validationFailure } from "../../../lib/failure";
import { useStreamSessions } from "../store/sessions";
import { connect, sendMessage } from "./connect";
import type { ScriptStep } from "./script";

const current = (id: string, attempt: number) => {
  const session = useStreamSessions.getState().sessions[id];
  return session?.attempt === attempt ? session : null;
};

/** True once these participants are live; false when one of them cannot be, or the session is gone. */
function allLive(id: string, attempt: number, participants: number[]): Promise<boolean> {
  return new Promise((resolve) => {
    const check = (): boolean => {
      const statuses = participants.map((i) => current(id, attempt)?.statuses[i]?.state);
      const live = statuses.every((s) => s === "live");
      const over = statuses.some((s) => s === undefined || s === "closed" || s === "failed" || s === "lost");
      if (live || over) resolve(live);
      return live || over;
    };
    if (check()) return;
    const stop = useStreamSessions.subscribe(() => {
      if (check()) stop();
    });
  });
}

/**
 * Connects again and sends the same messages with the same gaps; the new session starts its
 * checks over. Disconnecting stops it.
 */
export async function runScript(id: string, steps: ScriptStep[]): Promise<void> {
  if (steps.length === 0) return;
  await connect(id);
  const session = useStreamSessions.getState().sessions[id];
  if (!session) return;
  const { attempt } = session;
  const participants = [...new Set(steps.map((s) => s.participant))];
  if (participants.some((i) => i >= session.statuses.length)) {
    showFailure(validationFailure("The script uses a participant this connection no longer has."));
    return;
  }
  if (!(await allLive(id, attempt, participants))) return;
  for (const step of steps) {
    await new Promise((resolve) => setTimeout(resolve, step.gapMs));
    if (current(id, attempt)?.statuses[step.participant]?.state !== "live") return;
    const result = await sendMessage(id, step.participant, step.payload);
    if (!result.ok) {
      showFailure(result.failure);
      return;
    }
  }
  useToasts.getState().show(`Run finished: ${steps.length} ${steps.length === 1 ? "message" : "messages"} sent`);
}
