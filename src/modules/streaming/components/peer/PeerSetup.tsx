import { Plus, Trash2 } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import { fieldClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import { Switch } from "../../../../components/Switch";
import { SelectField, TextField } from "../../../../components/TextField";
import type { ConnectionDraft } from "../../services/models";
import {
  channelSummary,
  credentialKey,
  emptyPeer,
  isMediaOnly,
  maxChannels,
  maxIceServers,
  signalingKinds,
  type PeerChannel,
  type PeerOptions,
} from "../../services/peer";
import { SetupSection } from "../setup/SetupSection";
import { CallSetup } from "./CallSetup";

interface Props {
  draft: ConnectionDraft;
  /** Listed secret fields with no value on this device. */
  missing: string[];
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
}

const retryOptions = [
  { value: "", label: "Until it arrives" },
  { value: "0", label: "Never" },
  { value: "3", label: "At most 3 times" },
];

/** The setup sections that only WebRTC has; they go into the setup list. */
export function PeerSetup({ draft, missing, onChange }: Props) {
  const peer = draft.peer ?? emptyPeer();
  const patch = (change: Partial<PeerOptions>) => onChange((d) => ({ ...d, peer: { ...(d.peer ?? emptyPeer()), ...change } }));
  const server = (id: string, change: Partial<PeerOptions["iceServers"][number]>) =>
    patch({ iceServers: peer.iceServers.map((s) => (s.id === id ? { ...s, ...change } : s)) });
  const channel = (id: string, change: Partial<PeerChannel>) =>
    patch({ channels: peer.channels.map((c) => (c.id === id ? { ...c, ...change } : c)) });
  const signaling = signalingKinds.find((k) => k.value === peer.signaling);

  return (
    <>
      <SetupSection title="Signaling" value={signaling?.label ?? ""} defaultOpen>
        <div className="flex flex-col gap-2 p-3">
          <SelectField
            label="How offer and answer reach the other side"
            value={peer.signaling}
            onChange={(event) => {
              const next = signalingKinds.find((k) => k.value === event.target.value)?.value;
              if (next) patch({ signaling: next });
            }}
          >
            {signalingKinds.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </SelectField>
          {peer.signaling === "http" ? (
            <Switch
              label="Send as JSON"
              description='{"type":"offer","sdp":"…"} instead of the SDP alone.'
              checked={peer.json}
              onCheckedChange={(json) => patch({ json })}
            />
          ) : null}
          {peer.signaling === "websocket" ? (
            <>
              <TextField
                label="Field of the offer"
                helper='Sent as {"type":"offer","sdp":"…"} with the usual name.'
                spellCheck={false}
                value={peer.offerPath}
                onChange={(e) => patch({ offerPath: e.target.value })}
              />
              <TextField
                label="Field of the answer"
                helper="A dot goes into an object, as in data.sdp."
                spellCheck={false}
                value={peer.answerPath}
                onChange={(e) => patch({ answerPath: e.target.value })}
              />
              <TextField
                label="Field of a candidate"
                spellCheck={false}
                value={peer.candidatePath}
                onChange={(e) => patch({ candidatePath: e.target.value })}
              />
            </>
          ) : null}
          {isMediaOnly(peer.signaling) ? (
            <p className="text-xs text-on-surface-variant">
              A media server has no data channels, so there is no Connect: start the call. A token goes under Auth.
            </p>
          ) : null}
        </div>
      </SetupSection>
      <SetupSection
        title="STUN and TURN servers"
        value={peer.iceServers.length === 0 ? "None" : peer.iceServers.map((s) => s.url || "new server").join(", ")}
      >
        <div className="flex flex-col gap-3 p-3">
          {peer.iceServers.map((s, index) => (
            <fieldset key={s.id} className="flex flex-col gap-2">
              <legend className="sr-only">Server {index + 1}</legend>
              <div className="flex items-end gap-1.5">
                <div className="min-w-0 flex-1">
                  <TextField
                    label={`Server ${index + 1}`}
                    placeholder="Example: turn:turn.example.com:3478"
                    spellCheck={false}
                    value={s.url}
                    onChange={(e) => server(s.id, { url: e.target.value })}
                  />
                </div>
                <IconButton
                  icon={Trash2}
                  label={`Remove server ${index + 1}`}
                  onClick={() => patch({ iceServers: peer.iceServers.filter((other) => other.id !== s.id) })}
                />
              </div>
              <div className="flex gap-2">
                <TextField
                  label="User name"
                  spellCheck={false}
                  value={s.username}
                  onChange={(e) => server(s.id, { username: e.target.value })}
                />
                <TextField
                  label="Password"
                  type="password"
                  autoComplete="off"
                  placeholder={missing.includes(credentialKey(s.id)) ? "Not set on this device" : undefined}
                  value={s.credential}
                  onChange={(e) => server(s.id, { credential: e.target.value })}
                />
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            className={`${smallTextButtonClass} self-start`}
            disabled={peer.iceServers.length >= maxIceServers}
            onClick={() => patch({ iceServers: [...peer.iceServers, { id: crypto.randomUUID(), url: "", username: "", credential: "" }] })}
          >
            <Plus size={16} aria-hidden /> Add server
          </button>
          <p className="text-xs text-on-surface-variant">
            Passwords stay on this device. Only stun: and turn: addresses work; TURN over TLS is not supported yet.
          </p>
          <Switch
            label="Relay only"
            description="Use only the way through the TURN server, to test it."
            checked={peer.relayOnly}
            onCheckedChange={(relayOnly) => patch({ relayOnly })}
          />
        </div>
      </SetupSection>
      {isMediaOnly(peer.signaling) ? null : <SetupSection title="Channels" value={peer.channels.map((c) => c.label || "unnamed").join(", ") || "None"}>
        <div className="flex flex-col gap-3 p-3">
          {peer.channels.map((c, index) => (
            <fieldset key={c.id} className="flex flex-col gap-2">
              <legend className="sr-only">Channel {index + 1}</legend>
              <div className="flex items-end gap-1.5">
                <div className="min-w-0 flex-1">
                  <TextField
                    label={`Channel ${index + 1}`}
                    value={c.label}
                    spellCheck={false}
                    placeholder="Example: chat"
                    helper={channelSummary(c)}
                    onChange={(e) => channel(c.id, { label: e.target.value })}
                  />
                </div>
                <IconButton
                  icon={Trash2}
                  label={`Remove channel ${index + 1}`}
                  disabled={peer.channels.length === 1}
                  onClick={() => patch({ channels: peer.channels.filter((other) => other.id !== c.id) })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Send again, channel ${index + 1}`}
                  className={`${fieldClass} w-auto!`}
                  value={c.maxRetransmits === null ? "" : String(c.maxRetransmits)}
                  onChange={(e) => channel(c.id, { maxRetransmits: e.target.value === "" ? null : Number(e.target.value) })}
                >
                  {retryOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <Switch label="Ordered" checked={c.ordered} onCheckedChange={(ordered) => channel(c.id, { ordered })} />
              </div>
              <TextField
                label="Subprotocol"
                spellCheck={false}
                value={c.protocol}
                onChange={(e) => channel(c.id, { protocol: e.target.value })}
              />
            </fieldset>
          ))}
          <button
            type="button"
            className={`${smallTextButtonClass} self-start`}
            disabled={peer.channels.length >= maxChannels}
            onClick={() =>
              patch({
                channels: [
                  ...peer.channels,
                  { id: crypto.randomUUID(), label: `channel ${peer.channels.length + 1}`, ordered: true, maxRetransmits: null, protocol: "" },
                ],
              })
            }
          >
            <Plus size={16} aria-hidden /> Add channel
          </button>
        </div>
      </SetupSection>}
      <CallSetup settings={peer.call} onChange={(change) => patch({ call: { ...peer.call, ...change } })} />
    </>
  );
}
