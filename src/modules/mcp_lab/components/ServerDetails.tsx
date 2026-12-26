import { Circle, CircleCheck, Link, Pencil, Trash2, Unlink } from "lucide-react";

import type { McpInspection } from "../../../lib/ipc/mcp";
import { failureMessage } from "../../../lib/query";
import { filledButtonClass, textButtonClass } from "../../../components/dialog/Dialog";
import { SectionCard } from "../../../components/SectionCard";
import type { Connection } from "../store/connections";
import type { McpServer } from "../services/models";
import { useInspection } from "../hooks/useInspection";
import { connectionLabel } from "../services/status";

interface Props {
  server: McpServer;
  connection: Connection | undefined;
  /** False until Rust has the project open. */
  ready: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);

const transportLabel = { stdio: "STDIO", http: "Streamable HTTP", sse: "SSE · Deprecated" } as const;

function Fields({ fields }: { fields: [string, string][] }) {
  return (
    <dl className="space-y-4 p-4">
      {fields.map(([label, value]) => (
        <div key={label}>
          <dt className="truncate text-xs text-on-surface-variant">{label}</dt>
          <dd className="mt-1 font-mono text-sm break-all select-text">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Target fields come from Rust, which masks this device's secrets in them. */
function targetFields(server: McpServer, target: McpInspection | undefined): [string, string][] {
  const fields: [string, string][] = [["Transport", transportLabel[server.draft.transport]]];
  if (!target) return fields;
  if (target.command !== null) fields.push(["Command", target.command]);
  if (target.url !== null) fields.push(["URL", target.url]);
  if (target.args.length > 0) fields.push(["Arguments", JSON.stringify(target.args)]);
  if (target.cwd !== null) fields.push(["Working directory", target.cwd]);
  return fields;
}

/** The settings view of one server. */
export function ServerDetails({ server, connection, ready, onConnect, onDisconnect, onEdit, onDelete }: Props) {
  const inspection = useInspection(server);
  const { draft } = server;
  const busy = connection?.busy === true;
  const connected = connection?.phase === "connected";
  const era = (connected ? connection.era : undefined) ?? draft.settings.protocolEra;
  const info = connection?.serverInfo;
  const timeout = draft.settings.timeoutSeconds;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center gap-4">
        <h2 className="min-w-0 flex-1 truncate font-headline text-title-l">{draft.name}</h2>
        <button
          type="button"
          className={filledButtonClass}
          disabled={busy || !ready}
          onClick={connected ? onDisconnect : onConnect}
        >
          {connected ? <Unlink size={18} aria-hidden /> : <Link size={18} aria-hidden />}
          {busy ? "Working…" : connected ? "Disconnect" : "Connect"}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="inline-flex items-center gap-1 rounded-tag border border-outline-variant px-2 py-1">
          {connected ? <CircleCheck size={16} aria-hidden /> : <Circle size={16} aria-hidden />}
          {connectionLabel(connection)}
        </span>
        <span className="rounded-tag border border-outline-variant px-2 py-1">Era: {era}</span>
        <button type="button" className={textButtonClass} disabled={busy} onClick={onEdit}>
          <Pencil size={16} aria-hidden /> Edit server
        </button>
        <button type="button" className={`${textButtonClass} text-error!`} disabled={busy} onClick={onDelete}>
          <Trash2 size={16} aria-hidden /> Delete
        </button>
      </div>
      {connection?.failure ? (
        <p role="alert" className="mt-3 text-sm text-error">
          {connection.failure.message}
        </p>
      ) : null}
      <h3 className="mt-6 mb-3 text-title-m">Settings</h3>
      <div className="space-y-4">
        <SectionCard title="Connection">
          <Fields fields={targetFields(server, inspection.data)} />
          {inspection.isError ? (
            <p className="px-4 pb-4 text-sm text-error">{failureMessage(inspection.error)}</p>
          ) : null}
        </SectionCard>
        <SectionCard title="Protocol">
          <Fields
            fields={[
              ["Protocol era", draft.settings.protocolEra],
              ["Timeout", timeout === null ? "App setting" : `${timeout} seconds`],
            ]}
          />
        </SectionCard>
        <SectionCard title="Device secrets">
          <Fields
            fields={[
              ["Environment keys", Object.keys(draft.env).join(", ")],
              ["Header keys", Object.keys(draft.headers).join(", ")],
              [
                "Secret storage",
                `Values stay on this device. ${inspection.data?.missingSecretKeys.length ?? 0} missing on this device.`,
              ],
            ]}
          />
        </SectionCard>
        {connected ? (
          <SectionCard title="Connection info">
            <Fields
              fields={[
                ["Server", text(info?.["name"], draft.name)],
                ["Version", text(info?.["version"], "Not provided")],
              ]}
            />
          </SectionCard>
        ) : null}
      </div>
    </div>
  );
}
