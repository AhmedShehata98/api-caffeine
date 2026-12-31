import { showFailure } from "../../../components/toast/toast";
import { setStreamMapping } from "../../../lib/ipc/stream";
import { useStreamDrafts } from "../store/drafts";
import { useStreamSessions } from "../store/sessions";
import { dropTraffic, pullRows } from "../store/traffic";

/** Has Rust read the kept messages with the draft's fields, then pulls them again. */
export async function applyMapping(id: string): Promise<void> {
  const mapping = useStreamDrafts.getState().open[id]?.draft.mapping;
  const session = useStreamSessions.getState().sessions[id];
  if (!mapping || !session || session.number === null) return;
  const { number, attempt } = session;
  useStreamSessions.setState((s) => {
    const current = s.sessions[id];
    if (current?.attempt !== attempt) return s;
    return { sessions: { ...s.sessions, [id]: { ...current, applied: { ...current.applied, mapping } } } };
  });
  const result = await setStreamMapping(id, number, mapping);
  if (!result.ok) {
    showFailure(result.failure);
    return;
  }
  dropTraffic(id);
  await pullRows(id, number);
}
