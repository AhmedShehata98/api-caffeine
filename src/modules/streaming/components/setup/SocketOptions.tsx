import { TextField } from "../../../../components/TextField";
import { closeMeaning, maySend } from "../../constants/closeCodes";
import { defaultMaxMessageMb, subprotocolList, type ConnectionDraft } from "../../services/models";

interface Props {
  draft: ConnectionDraft;
  onChange: (change: (draft: ConnectionDraft) => ConnectionDraft) => void;
}

const within = (text: string, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.trunc(Number(text)) || min));

/** The options only a WebSocket has. */
export function SocketOptions({ draft, onChange }: Props) {
  const patch = (change: Partial<ConnectionDraft>) => onChange((d) => ({ ...d, ...change }));
  // Socket.IO has pings and subprotocols of its own, and no close codes to choose.
  const plain = draft.socketio === null;
  return (
    <>
      {plain ? (
      <>
      <TextField
        label="Subprotocols"
        helper="Names offered to the server, separated by commas."
        placeholder="Example: chat.v2, json"
        value={draft.subprotocols}
        onChange={(e) => patch({ subprotocols: e.target.value })}
      />
      <TextField
        label="Ping every (seconds)"
        helper={draft.pingSeconds === 0 ? "0 sends no pings. The server's pings are still answered." : "Each reply time is listed."}
        type="number"
        min={0}
        max={3600}
        value={draft.pingSeconds}
        onChange={(e) => patch({ pingSeconds: within(e.target.value, 0, 3600) })}
      />
      {draft.pingSeconds > 0 ? (
        <TextField
          label="Ping message (optional)"
          helper="Sent instead of a ping, for servers that need a message."
          placeholder='Example: {"type":"ping"}'
          value={draft.pingText}
          onChange={(e) => patch({ pingText: e.target.value })}
        />
      ) : null}
      </>
      ) : null}
      <TextField
        label="Largest message (MB)"
        type="number"
        min={1}
        max={defaultMaxMessageMb}
        value={draft.maxMessageMb}
        onChange={(e) => patch({ maxMessageMb: within(e.target.value, 1, defaultMaxMessageMb) })}
      />
      {plain ? (
      <TextField
        label="Close code of Disconnect"
        type="number"
        helper={closeMeaning(draft.closeCode)}
        error={maySend(draft.closeCode) ? null : "This code may not be sent. Use 1000, or 3000 to 4999."}
        value={draft.closeCode}
        onChange={(e) => patch({ closeCode: Math.trunc(Number(e.target.value)) })}
      />
      ) : null}
    </>
  );
}

export const socketSummary = (draft: ConnectionDraft): string[] => draft.socketio !== null ? [] : [
  ...subprotocolList(draft.subprotocols).slice(0, 2),
  ...(draft.pingSeconds > 0 ? [`ping every ${draft.pingSeconds} s`] : []),
];
