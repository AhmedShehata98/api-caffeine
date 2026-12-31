import { useCall } from "../../hooks/useCall";
import { useCallPage } from "../../hooks/useCallPage";
import type { CallSettings } from "../../services/call/settings";
import { callsOpenInBrowser } from "../../services/callPage/where";
import { callTarget } from "../../services/callTarget";
import type { ConnectionDraft } from "../../services/models";
import { emptyPeer } from "../../services/peer";
import { BrowserCallView } from "../call/BrowserCallView";
import { CallView } from "../call/CallView";

interface Props {
  connectionId: string;
  projectId: string;
  draft: ConnectionDraft;
}

/** A call to a media server over WHIP or WHEP. There are no channels, so nothing to connect first. */
export function MediaCall({ connectionId, projectId, draft }: Props) {
  const { call, state } = useCall(connectionId, true);
  const page = useCallPage(connectionId, true);
  const peer = draft.peer ?? emptyPeer();
  const live = draft.request.url.trim() !== "";
  // The protocol decides the direction, whatever the settings say.
  const settings: CallSettings = { ...peer.call, direction: peer.signaling === "whip" ? "sendonly" : "recvonly" };
  return (
    <section aria-label="Preview" className="flex h-full min-h-0 flex-col pt-3">
      {callsOpenInBrowser() ? (
        <BrowserCallView page={page} live={live} onOpen={(browse) => page.open({ draft, projectId, settings, browse })} />
      ) : (
        <CallView
          call={call}
          state={state}
          live={live}
          signaling={peer.signaling}
          onStart={() => void call.start(callTarget(connectionId, projectId, draft), settings)}
        />
      )}
    </section>
  );
}
