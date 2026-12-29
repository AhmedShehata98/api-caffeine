import { discardStreamDrafts } from "../store/drafts";
import { useStreamSessions } from "../store/sessions";
import { useStreamTraffic } from "../store/traffic";
import { useStreamView } from "../store/view";

/**
 * Drops everything this window holds for a project that is left. Rust ends the sessions
 * itself when its scope changes.
 */
export function discardStreamWork(): void {
  discardStreamDrafts();
  useStreamSessions.setState({ sessions: {} });
  useStreamTraffic.setState({ traffic: {} });
  useStreamView.setState({ lastId: null });
}
