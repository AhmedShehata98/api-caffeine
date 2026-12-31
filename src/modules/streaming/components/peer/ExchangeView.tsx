import type { StreamPeer } from "../../../../lib/ipc/stream";
import { describePeer } from "../../services/connect";
import { DescriptionExchange } from "./DescriptionExchange";
import { PeerSteps } from "./PeerSteps";

/** The way to the other side while it is made by copy and paste. */
export function ExchangeView({ connectionId, peer }: { connectionId: string; peer: StreamPeer }) {
  const kind = peer.answer !== null ? "answer" : "offer";
  const sdp = peer.answer ?? peer.offer;
  // What is asked for next; nothing while the other side only has to act.
  const wanted = peer.waiting === "offer" ? "offer" : peer.waiting === "answer" ? "answer" : null;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-155 flex-col gap-4">
        <PeerSteps peer={peer} />
        <DescriptionExchange
          own={sdp === null ? null : { kind, sdp }}
          wanted={wanted}
          onUse={async (text) => {
            const result = await describePeer(connectionId, text);
            return result.ok ? null : result.failure.message;
          }}
        />
      </div>
    </div>
  );
}
