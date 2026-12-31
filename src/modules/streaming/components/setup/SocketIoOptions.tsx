import { selectClass, textAreaClass, errorTextClass } from "../../../../components/forms";
import { TextField } from "../../../../components/TextField";
import { transports, type SocketIoOptions } from "../../services/models";

interface Props {
  options: SocketIoOptions;
  onChange: (change: Partial<SocketIoOptions>) => void;
}

/** Where on the server a Socket.IO connection goes, and how it gets there. */
export function SocketIoServer({ options, onChange }: Props) {
  return (
    <div className="flex flex-col gap-2 p-3">
      <TextField
        label="Namespace"
        helper="Empty is /. It is not part of the address."
        placeholder="Example: /support"
        value={options.namespace}
        onChange={(e) => onChange({ namespace: e.target.value })}
      />
      <TextField
        label="Path"
        helper="Empty is /socket.io/, the server's usual one."
        value={options.path}
        onChange={(e) => onChange({ path: e.target.value })}
      />
      <label className="flex flex-col gap-1 text-sm">
        Transport
        <select
          value={options.transport}
          onChange={(e) => onChange({ transport: transports.find((t) => t.value === e.target.value)?.value ?? "upgrade" })}
          className={selectClass}
        >
          {transports.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <div className="w-56">
        <TextField
          label="Wait for an acknowledgement (seconds)"
          type="number"
          min={1}
          max={600}
          value={options.ackSeconds}
          onChange={(e) => onChange({ ackSeconds: Math.min(600, Math.max(1, Math.trunc(Number(e.target.value)) || 1)) })}
        />
      </div>
    </div>
  );
}

function isObject(text: string): boolean {
  try {
    const value: unknown = JSON.parse(text.replace(/\{\{[^{}]*\}\}/g, "0"));
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

/** What is sent as the namespace is joined. */
export function AuthPayload({ options, missing, onChange }: Props & { missing: boolean }) {
  const invalid = options.auth.trim() !== "" && !isObject(options.auth);
  return (
    <div className="flex flex-col gap-1 p-3">
      <textarea
        aria-label="Auth payload"
        aria-invalid={invalid ? true : undefined}
        rows={3}
        spellCheck={false}
        value={options.auth}
        placeholder={missing ? "Not set on this device" : 'Example: {"token":"{{token}}"}'}
        onChange={(e) => onChange({ auth: e.target.value })}
        className={`field-sizing-content max-h-48 resize-none font-mono text-sm ${textAreaClass}`}
      />
      {invalid ? <p className={errorTextClass}>Enter a JSON object.</p> : null}
      <p className="text-xs text-on-surface-variant">
        A token, password or key written here stays on this device. A {"{{variable}}"} is shared.
      </p>
    </div>
  );
}
