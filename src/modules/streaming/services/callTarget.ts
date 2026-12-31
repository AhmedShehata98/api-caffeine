/** Who a connection's call is made to, from what was connected. */
import { callStreamOffer, callStreamServers } from "../../../lib/ipc/stream";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import type { Session } from "../store/sessions";
import { CallError } from "./call/link";
import type { CallTarget } from "./call/call";
import { secretKeysOf } from "./connect";
import { emptyPeer, peerKind } from "./peer";

export function callTarget(connectionId: string, session: Session): CallTarget {
  const draft = session.applied;
  const peer = draft.peer ?? emptyPeer();
  if (peer.signaling === "practice") return { type: "practice" };
  const target = () => ({
    id: connectionId,
    projectId: session.projectId,
    secretKeys: secretKeysOf(draft),
    mapping: draft.mapping,
    kind: peerKind(peer, draft.request),
  });
  const variables = () => activeEnvironmentSnapshot(session.projectId);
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
    signal:
      peer.signaling === "http"
        ? {
            type: "http",
            post: async (offer) => {
              const result = await callStreamOffer(target(), variables(), offer);
              if (!result.ok) throw new CallError(result.failure.message);
              return result.value;
            },
          }
        : { type: "manual", offers: peer.signaling === "offer" },
  };
}
