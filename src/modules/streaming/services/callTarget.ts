/** Who a connection's call is made to, from its setup. */
import { callStreamClose, callStreamOffer, callStreamServers } from "../../../lib/ipc/stream";
import { showFailure } from "../../../components/toast/toast";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import { CallError } from "./call/link";
import type { CallTarget } from "./call/call";
import { secretKeysOf } from "./connect";
import type { ConnectionDraft } from "./models";
import { emptyPeer, peerKind, usesAddress } from "./peer";

export function callTarget(connectionId: string, projectId: string, draft: ConnectionDraft): CallTarget {
  const peer = draft.peer ?? emptyPeer();
  if (peer.signaling === "practice") return { type: "practice" };
  const target = () => ({
    id: connectionId,
    projectId,
    secretKeys: secretKeysOf(draft),
    mapping: draft.mapping,
    kind: peerKind(peer, draft.request),
  });
  const variables = () => activeEnvironmentSnapshot(projectId);
  return {
    type: "peer",
    config: async () => {
      const result = await callStreamServers(target(), variables());
      if (!result.ok) throw new CallError(result.failure.message);
      return {
        iceServers: result.value.map((server) => ({
          urls: server.url,
          username: server.username,
          credential: server.credential,
        })),
        iceTransportPolicy: peer.relayOnly ? "relay" : "all",
      };
    },
    signal: usesAddress(peer.signaling)
      ? {
          type: "http",
          post: async (offer) => {
            const opened = target();
            const used = variables();
            const result = await callStreamOffer(opened, used, offer);
            if (!result.ok) throw new CallError(result.failure.message);
            const { sdp, candidates, resource } = result.value;
            return {
              sdp,
              candidates: candidates.map((c) => ({
                candidate: c.candidate,
                sdpMid: c.sdpMid,
                sdpMLineIndex: c.sdpMLineIndex,
              })),
              close:
                resource === null
                  ? null
                  : () =>
                      void callStreamClose(opened, used, resource).then((closed) => {
                        if (!closed.ok) showFailure(closed.failure);
                      }),
            };
          },
        }
      : { type: "manual", offers: peer.signaling === "offer" },
  };
}
