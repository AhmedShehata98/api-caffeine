import { useCall } from "../../hooks/useCall";
import { callTarget } from "../../services/callTarget";
import type { ConnectionDraft } from "../../services/models";
import { emptyPeer } from "../../services/peer";
import { CallView } from "../call/CallView";

interface Props {
  connectionId: string;
  projectId: string;
  draft: ConnectionDraft;
}

/** A call to a media server over WHIP or WHEP. There are no channels, so nothing to connect first. */
export function MediaCall({ connectionId, projectId, draft }: Props) {
  const { call, state } = useCall(connectionId, true);
  const peer = draft.peer ?? emptyPeer();
  const whip = peer.signaling === "whip";
  return (
    <section aria-label="Preview" className="flex h-full min-h-0 flex-col pt-3">
      <CallView
        call={call}
        state={state}
        live={draft.request.url.trim() !== ""}
        signaling={peer.signaling}
        onStart={() =>
          void call.start(callTarget(connectionId, projectId, draft), {
            ...peer.call,
            // The protocol decides it, whatever the settings say.
            direction: whip ? "sendonly" : "recvonly",
          })
        }
      />
    </section>
  );
}
