import { Radio } from "lucide-react";

import { isPractice } from "../../constants/practice";
import { subprotocolList, type ConnectionDraft, type StreamProtocol } from "../../services/models";

/** What Connect will do. */
export function ReadyView({ protocol, draft }: { protocol: StreamProtocol; draft: ConnectionDraft }) {
  const { request } = draft;
  const headers = request.headers.filter((r) => r.enabled && r.key.trim() !== "").length;
  const auth = {
    none: null,
    bearer: "Sends a Bearer token",
    basic: "Signs in with Basic auth",
    apiKey: "Sends an API key",
  }[request.auth.type];
  const webSocket = protocol === "websocket";
  const socketio = webSocket ? draft.socketio : null;
  const offered = webSocket && !socketio ? subprotocolList(draft.subprotocols) : [];
  const lines = [
    isPractice(request.url)
      ? `Runs a practice ${webSocket ? "socket" : "stream"} on this computer`
      : socketio
        ? `Joins the Socket.IO namespace ${socketio.namespace.trim() || "/"} at ${request.url.trim()}`
        : webSocket
        ? `Opens a WebSocket to ${request.url.trim()}`
        : `Sends one ${request.method} request to ${request.url.trim()}`,
    ...(offered.length > 0 ? [`Offers ${offered.join(", ")}`] : []),
    ...(auth ? [auth] : []),
    ...(socketio && socketio.auth.trim() !== "" ? ["Sends an auth payload"] : []),
    ...(headers > 0 ? [`Adds ${headers} ${headers === 1 ? "header" : "headers"}`] : []),
    draft.reconnect ? "Reconnects when the connection is lost" : "Does not reconnect by itself",
  ];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Radio size={32} aria-hidden className="text-on-surface-variant" />
      {request.url.trim() === "" ? (
        <p className="max-w-sm text-sm text-on-surface-variant">Enter the address of {webSocket ? "a WebSocket" : "an event stream"} above.</p>
      ) : (
        <>
          <h2 className="font-headline text-title-l">Ready to connect</h2>
          <ul className="max-w-md text-sm break-words text-on-surface-variant">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
