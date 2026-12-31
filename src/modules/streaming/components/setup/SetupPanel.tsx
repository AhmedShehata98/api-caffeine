import { TriangleAlert } from "lucide-react";

import { Switch } from "../../../../components/Switch";
import { TextField } from "../../../../components/TextField";
import { isCredentialHeader } from "../../../../lib/headers";
import {
  AuthTab,
  BodyTab,
  KeyValueTable,
  urlWithParams,
  type HttpRequestDraft,
  type SecretColumn,
} from "../../../requests/requests";
import {
  emptySocketIo,
  headerKey,
  isVariableReference,
  participantName,
  toSocketIo,
  toWebSocket,
  transports,
  type ConnectionDraft,
  type SocketIoOptions,
  type StreamProtocol,
} from "../../services/models";
import { ConnectedButtonGroup } from "../ConnectedButtonGroup";
import { usesAddress } from "../../services/peer";
import { PeerSetup } from "../peer/PeerSetup";
import { segmentedListClass, smallTonalButtonClass } from "../styles";
import { MessagesEditor } from "./MessagesEditor";
import { ParticipantsEditor } from "./ParticipantsEditor";
import { SetupSection } from "./SetupSection";
import { Sheet } from "./Sheet";
import { AuthPayload, SocketIoServer } from "./SocketIoOptions";
import { SocketOptions, socketSummary } from "./SocketOptions";

interface Props {
  protocol: StreamProtocol;
  draft: ConnectionDraft;
  /** Listed secret fields with no value on this device. */
  missing: string[];
  /** Counts the requests to show Auth; above zero it starts open. */
  revealAuth: number;
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
  /** Why the connection cannot be saved, said in full. */
  saveBlocked: string | null;
  /** The address, while the bar shows the wave instead. */
  address: React.ReactNode;
  /** Given when the running connection does not have the changes. */
  onReconnect: (() => void) | null;
  /** Given once there are messages to go back to. */
  onClose?: (() => void) | undefined;
}

const authLabels = { none: "None", bearer: "Bearer token", basic: "Basic auth", apiKey: "API key" };
const bodyLabels = {
  none: "None",
  json: "JSON",
  formData: "form-data",
  urlEncoded: "x-www-form-urlencoded",
  raw: "raw",
  graphql: "GraphQL",
};

const secretName = /token|api[_-]?key|secret|password/i;

function names(rows: HttpRequestDraft["headers"]): string {
  const list = rows.filter((r) => r.enabled && r.key.trim() !== "").map((r) => r.key.trim());
  return list.length === 0 ? "None" : list.join(", ");
}

function messagesValue(messages: ConnectionDraft["messages"]): string {
  if (messages.length === 0) return "None";
  const first = messages.filter((m) => m.onConnect).length;
  return `${messages.length} saved${first > 0 ? ` · ${first} on connect` : ""}`;
}

export function SetupPanel({ draft, missing, revealAuth, protocol, onChange, saveBlocked, address, onReconnect, onClose }: Props) {
  const { request } = draft;
  const webSocket = protocol === "websocket";
  const socketio = webSocket ? draft.socketio : null;
  const webRtc = protocol === "webrtc";
  /** Only a POSTed offer is an HTTP request. */
  const http = !webRtc || usesAddress(draft.peer?.signaling ?? "practice");
  const patchSocketIo = (change: Partial<SocketIoOptions>) =>
    onChange((d) => ({ ...d, socketio: { ...(d.socketio ?? emptySocketIo()), ...change } }));
  const patch = (change: Partial<HttpRequestDraft>) =>
    onChange((d) => ({ ...d, request: { ...d.request, ...change } }));

  const secrets: SecretColumn = {
    isSecret: (row) => isCredentialHeader(row.key.trim()) || draft.secretKeys.includes(headerKey(row.key)),
    isLocked: (row) => isCredentialHeader(row.key.trim()),
    isMissing: (row) => row.value === "" && missing.includes(headerKey(row.key)),
    onToggle: (row, secret) =>
      onChange((d) => {
        const key = headerKey(row.key);
        const rest = d.secretKeys.filter((k) => k !== key);
        return { ...d, secretKeys: secret ? [...rest, key] : rest };
      }),
  };

  /** A renamed secret header stays secret. */
  const setHeaders = (headers: HttpRequestDraft["headers"]) =>
    onChange((d) => {
      const before = d.request.headers;
      const renamed = headers.length === before.length ? headers : [];
      const carried = renamed.flatMap((row, i) => {
        const old = before[i];
        return old && old.key !== row.key && d.secretKeys.includes(headerKey(old.key)) ? [headerKey(row.key)] : [];
      });
      return { ...d, secretKeys: [...new Set([...d.secretKeys, ...carried])], request: { ...d.request, headers } };
    });

  const exposed = request.params.find(
    (p) => p.enabled && secretName.test(p.key) && p.value !== "" && !isVariableReference(p.value),
  );
  const missingAuth = missing.some((key) => key.startsWith("auth."));

  return (
    <Sheet
      title="Set up"
      onClose={onClose}
      footer={
        onReconnect === null ? null : (
          <div className="flex shrink-0 items-center gap-2 border-t border-outline-variant p-3">
            <span className="min-w-0 flex-1 text-xs text-on-surface-variant">Used from the next connection.</span>
            <button type="button" className={smallTonalButtonClass} onClick={onReconnect}>
              Reconnect to apply
            </button>
          </div>
        )
      }
    >
      <div className="flex flex-col gap-3 px-3 pb-3">
        {saveBlocked === null ? null : <p className="text-xs text-on-surface-variant">{saveBlocked}</p>}
        {address === null ? null : <div className="flex">{address}</div>}
        {webSocket ? (
          <ConnectedButtonGroup
            label="Kind of connection"
            fill
            value={socketio ? "socketio" : "websocket"}
            options={[
              { value: "websocket", label: "WebSocket" },
              { value: "socketio", label: "Socket.IO" },
            ]}
            onChange={(kind) => onChange(kind === "socketio" ? toSocketIo : toWebSocket)}
          />
        ) : null}
        <ul className={segmentedListClass}>
          {webRtc ? <PeerSetup draft={draft} missing={missing} onChange={onChange} /> : null}
          {webSocket ? (
            <SetupSection
              title="Participants"
              value={draft.participants.length === 0 ? "None" : draft.participants.map(participantName).join(", ")}
            >
              <ParticipantsEditor draft={draft} missing={missing} onChange={onChange} />
            </SetupSection>
          ) : null}
          {socketio ? (
            <SetupSection
              title="Socket.IO"
              value={`${socketio.namespace.trim() || "/"} · ${transports.find((t) => t.value === socketio.transport)?.label ?? ""}`}
            >
              <SocketIoServer options={socketio} onChange={patchSocketIo} />
            </SetupSection>
          ) : null}
          {http ? (
          <>
          <SetupSection title="Params" value={names(request.params)}>
            {exposed ? (
              <p className="flex gap-2 px-3 py-2 text-xs text-status-4xx">
                <TriangleAlert size={14} aria-hidden className="mt-px shrink-0" />“{exposed.key}” is saved in the address
                and shared with the project. To keep it on this device, use Auth, API key, Query params.
              </p>
            ) : null}
            <KeyValueTable
              label="Params"
              items={request.params}
              onChange={(params) => patch({ params, url: urlWithParams(request.url, params) })}
            />
          </SetupSection>
          <SetupSection title="Headers" value={names(request.headers)}>
            {webSocket && (request.headers.some((h) => h.enabled && h.key.trim() !== "") || request.auth.type !== "none") ? (
              <p className="px-3 py-2 text-xs text-on-surface-variant">
                Works here, not in a browser. A web page cannot set headers on a WebSocket.
              </p>
            ) : null}
            <KeyValueTable label="Headers" items={request.headers} onChange={setHeaders} secrets={secrets} />
          </SetupSection>
          <SetupSection
            key={revealAuth}
            defaultOpen={revealAuth > 0}
            title="Auth"
            value={authLabels[request.auth.type]}
          >
            <AuthTab
              auth={request.auth}
              onChange={(auth) => patch({ auth })}
              noneText="This connection does not use authorization."
              secretPlaceholder={missingAuth ? "Not set on this device" : undefined}
            />
          </SetupSection>
          {socketio ? (
            <SetupSection
              key={`io-${revealAuth}`}
              defaultOpen={revealAuth > 0}
              title="Auth payload"
              value={socketio.auth.trim() === "" && !missing.includes("io.auth") ? "None" : "Set"}
            >
              <AuthPayload options={socketio} missing={missing.includes("io.auth")} onChange={patchSocketIo} />
            </SetupSection>
          ) : null}
          </>
          ) : null}
          {webSocket || webRtc ? null : (
            <SetupSection title="Body" value={bodyLabels[request.body.type]}>
              <div className="h-64">
                <BodyTab body={request.body} onChange={(body) => patch({ body })} noneText="This connection sends no body." />
              </div>
            </SetupSection>
          )}
          {webSocket ? (
            <SetupSection title={socketio ? "Saved events" : "Messages"} value={messagesValue(draft.messages)}>
              <MessagesEditor
                socketIo={socketio !== null}
                messages={draft.messages}
                onChange={(change) => onChange((d) => ({ ...d, messages: change(d.messages) }))}
              />
            </SetupSection>
          ) : null}
          {webRtc ? null : (
          <SetupSection
            title="Options"
            value={[
              ...(webSocket ? socketSummary(draft) : []),
              `Reconnect ${draft.reconnect ? "on" : "off"}`,
              `notice after ${draft.silenceSeconds} s of silence`,
            ].join(" · ")}
          >
            <div className="flex flex-col gap-2 p-3">
              {webSocket ? <SocketOptions draft={draft} onChange={onChange} /> : null}
              <Switch
                label="Reconnect when the connection is lost"
                description={
                  webSocket
                    ? "Waits longer after each try. Messages sent while it was down are not resent."
                    : "Waits as the server asks and sends the last event ID."
                }
                checked={draft.reconnect}
                onCheckedChange={(reconnect) => onChange((d) => ({ ...d, reconnect }))}
              />
              <div className="w-56">
                <TextField
                  label="Notice after silence (seconds)"
                  type="number"
                  min={1}
                  max={3600}
                  value={draft.silenceSeconds}
                  onChange={(e) => {
                    const seconds = Math.min(3600, Math.max(1, Math.trunc(Number(e.target.value)) || 1));
                    onChange((d) => ({ ...d, silenceSeconds: seconds }));
                  }}
                />
              </div>
            </div>
          </SetupSection>
          )}
        </ul>
      </div>
    </Sheet>
  );
}
