import { Cable, ClipboardPaste, FlaskConical, KeyRound, ListPlus, RefreshCw, Route, Send, type LucideIcon } from "lucide-react";

import { isPractice, practiceScheme } from "../../constants/practice";
import { subprotocolList, type ConnectionDraft, type StreamProtocol } from "../../services/models";
import { channelSummary, emptyPeer, usesAddress } from "../../services/peer";
import { Art, practiceArt, type ArtKind } from "../Art";
import { segmentedListClass } from "../styles";

interface Line {
  icon: LucideIcon;
  title: string;
  detail?: string;
}

const authLines = { none: null, bearer: "Sends a Bearer token", basic: "Signs in with Basic auth", apiKey: "Sends an API key" };

function peerLines(draft: ConnectionDraft): Line[] {
  const peer = draft.peer ?? emptyPeer();
  const first: Line =
    peer.signaling === "practice"
      ? { icon: FlaskConical, title: "Connects to a practice peer on this computer" }
      : usesAddress(peer.signaling)
        ? {
            icon: Send,
            title: `${peer.signaling === "websocket" ? "Sends an offer over a WebSocket" : "POSTs an offer"} to ${draft.request.url.trim()}`,
          }
        : {
            icon: ClipboardPaste,
            title: peer.signaling === "offer" ? "Makes an offer for you to hand over" : "Waits for an offer you paste",
          };
  const servers = peer.iceServers.map((s) => s.url.trim()).filter(Boolean);
  return [
    first,
    {
      icon: Cable,
      title: `Opens ${peer.channels.length} data ${peer.channels.length === 1 ? "channel" : "channels"}`,
      detail: peer.channels.map((c) => `${c.label}: ${channelSummary(c)}`).join(" · "),
    },
    {
      icon: Route,
      title: servers.length === 0 ? "Uses no STUN or TURN server" : peer.relayOnly ? "Goes only through the TURN server" : "Asks the servers for more ways",
      detail: servers.length === 0 ? "Works on this computer and on networks that allow direct traffic" : servers.join(", "),
    },
  ];
}

function linesOf(protocol: StreamProtocol, draft: ConnectionDraft): Line[] {
  if (protocol === "webrtc") return peerLines(draft);
  const { request } = draft;
  const webSocket = protocol === "websocket";
  const socketio = webSocket ? draft.socketio : null;
  const url = request.url.trim();
  const headers = request.headers.filter((r) => r.enabled && r.key.trim() !== "");
  const auth = authLines[request.auth.type];
  const offered = webSocket && !socketio ? subprotocolList(draft.subprotocols) : [];

  const first: Line = isPractice(request.url)
    ? { icon: FlaskConical, title: `Runs a practice ${webSocket ? "socket" : "stream"} on this computer` }
    : socketio
      ? { icon: Cable, title: `Joins the Socket.IO namespace ${socketio.namespace.trim() || "/"} at ${url}` }
      : webSocket
        ? { icon: Cable, title: `Opens a WebSocket to ${url}` }
        : { icon: Send, title: `Sends one ${request.method} request to ${url}` };

  return [
    first,
    ...(offered.length > 0 ? [{ icon: Cable, title: `Offers ${offered.join(", ")}` }] : []),
    ...(auth ? [{ icon: KeyRound, title: auth }] : []),
    ...(socketio && socketio.auth.trim() !== "" ? [{ icon: KeyRound, title: "Sends an auth payload" }] : []),
    ...(headers.length > 0
      ? [
          {
            icon: ListPlus,
            title: `Adds ${headers.length} ${headers.length === 1 ? "header" : "headers"}`,
            detail: headers.map((h) => h.key.trim()).join(", "),
          },
        ]
      : []),
    {
      icon: RefreshCw,
      title: draft.reconnect ? "Reconnects when the connection is lost" : "Does not reconnect by itself",
      detail: "Change this under Options",
    },
  ];
}

function drawingFor(protocol: StreamProtocol, draft: ConnectionDraft): ArtKind {
  const url = draft.request.url.trim();
  if (protocol === "webrtc") return "chat";
  if (isPractice(url)) return practiceArt(url.slice(practiceScheme.length));
  if (protocol !== "websocket") return "orders";
  return draft.socketio ? "iochat" : "chat";
}

/** What Connect will do. */
export function ReadyView({ protocol, draft }: { protocol: StreamProtocol; draft: ConnectionDraft }) {
  const empty = draft.request.url.trim() === "" && (protocol !== "webrtc" || usesAddress(draft.peer?.signaling ?? "practice"));
  return (
    <div className="flex h-full flex-col items-center gap-2.5 overflow-y-auto p-6 text-center text-on-surface-variant">
      <Art kind={drawingFor(protocol, draft)} className="mt-auto w-65! shrink-0 [@media(max-height:719px)]:h-22" />
      {empty ? (
        <p className="mb-auto max-w-sm text-sm">
          Enter the address {protocol === "websocket" ? "of a WebSocket" : protocol === "webrtc" ? "to send the offer to" : "of an event stream"} above.
        </p>
      ) : (
        <>
          <h2 className="font-headline text-headline-m text-on-surface">Ready when you are</h2>
          <p className="text-sm">This is what Connect does:</p>
          <ul className={`${segmentedListClass} mt-1.5 mb-auto w-full max-w-110 shrink-0 text-left text-on-surface`}>
            {linesOf(protocol, draft).map((line) => (
              <li key={line.title}>
                <div className="flex min-h-14 items-center gap-3.5 px-4 py-2">
                  <line.icon size={20} aria-hidden className="shrink-0 text-on-surface-variant" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold break-words">{line.title}</span>
                    {line.detail === undefined ? null : (
                      <span className="truncate text-xs text-on-surface-variant">{line.detail}</span>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
