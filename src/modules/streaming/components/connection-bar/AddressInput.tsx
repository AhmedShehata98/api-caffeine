import { useMemo } from "react";

import { useActiveEnvironment, useVariableValues } from "../../../environments/environments";
import { MethodMenu, paramsFromUrl, UrlField } from "../../../requests/requests";
import type { ConnectionDraft, StreamProtocol } from "../../services/models";
import { signalingKinds, usesAddress } from "../../services/peer";
import { pillClass } from "../styles";

interface Props {
  protocol: StreamProtocol;
  draft: ConnectionDraft;
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
  onSubmit: () => void;
}

const addressKinds: Record<string, string> = { websocket: "WebSocket", whip: "WHIP", whep: "WHEP" };

/** The address in one pill: the method or the kind, then the field. */
export function AddressInput({ protocol, draft, onChange, onSubmit }: Props) {
  const values = useVariableValues();
  const environment = useActiveEnvironment();
  // A secret with no value on this device counts as known: connecting explains what is missing.
  const known = useMemo(() => {
    const names = new Set(values.keys());
    for (const v of environment?.variables ?? []) if (v.enabled && v.key.trim() !== "") names.add(v.key.trim());
    return names;
  }, [values, environment]);
  const webSocket = protocol === "websocket";
  const webRtc = protocol === "webrtc";
  const signaling = webRtc ? (draft.peer?.signaling ?? "practice") : null;

  // Only these send the offer somewhere.
  if (signaling !== null && !usesAddress(signaling)) {
    return (
      <div className={`${pillClass} h-12 min-w-0 flex-1 gap-2 pr-4 pl-2`}>
        <span className="shrink-0 rounded-full bg-stream-top px-3 py-1.5 text-xs font-semibold">WebRTC</span>
        <span className="truncate text-sm text-on-surface-variant">
          {signalingKinds.find((k) => k.value === signaling)?.label}
        </span>
      </div>
    );
  }

  return (
    // The pill draws the border and the focus, so the field inside has none. Nothing clips the variable list.
    <div
      data-address
      className={`${pillClass} h-12 min-w-0 flex-1 gap-1 pr-4 pl-2 [&_input]:border-0! [&_input]:bg-transparent! [&_input]:outline-none!`}
    >
      {webRtc ? (
        <span className="shrink-0 rounded-full bg-stream-top px-3 py-1.5 text-xs font-semibold">{addressKinds[signaling ?? ""] ?? "POST offer"}</span>
      ) : webSocket ? (
        <span className="shrink-0 rounded-full bg-stream-top px-3 py-1.5 text-xs font-semibold">
          {draft.socketio ? "Socket.IO" : "WebSocket"}
        </span>
      ) : (
        <MethodMenu
          method={draft.request.method}
          onChange={(method) => onChange((d) => ({ ...d, request: { ...d.request, method } }))}
        />
      )}
      <UrlField
        label="Stream address"
        placeholder={
          webRtc
            ? signaling === "websocket"
              ? "wss://example.com/signal"
              : `https://example.com/${signaling === "http" ? "offer" : signaling}`
            : draft.socketio
              ? "https://example.com"
              : webSocket
                ? "wss://example.com/socket"
                : "https://example.com/events"
        }
        value={draft.request.url}
        variableNames={known}
        onChange={(url) =>
          onChange((d) => ({ ...d, request: { ...d.request, url, params: paramsFromUrl(url, d.request.params) } }))
        }
        onSubmit={onSubmit}
      />
    </div>
  );
}
