import { discardLlmChats } from "../store/chats";
import { discardStreamDrafts } from "../store/drafts";
import { useStreamSessions } from "../store/sessions";
import { useStreamTraffic } from "../store/traffic";
import { useStreamView } from "../store/view";
import { ensureStreamScope } from "./scope";

/**
 * Ends the connections and drops everything this window holds for a project or account that
 * is left. Signing out unmounts `StreamingHost`, so the scope is closed here.
 */
export function discardStreamWork(): void {
  if (Object.keys(useStreamSessions.getState().sessions).length > 0) void ensureStreamScope(null, null);
  discardStreamDrafts();
  discardLlmChats();
  useStreamSessions.setState({ sessions: {} });
  useStreamTraffic.setState({ traffic: {} });
  useStreamView.setState({ lastIds: {}, composers: {} });
}
