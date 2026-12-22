import { Lock, LockOpen, Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { ProtocolEra, Transport } from "../../lib/ipc/mcp";
import type { Result } from "../../lib/ipc/result";
import { Dialog, filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { errorTextClass, fieldClass } from "../../lib/ui/forms";
import { showFailure } from "../../lib/ui/toast";
import { useConnections } from "./connections";
import { mcpCatalog } from "./instance";
import { isCredentialHeader, type McpServer } from "./models";
import { refreshMcpServers } from "./queries";
import { draftOf, formErrors, formOf, newRow, renameRow, type ServerForm, type ValueRow } from "./serverForm";

const transports: Transport[] = ["stdio", "http", "sse"];
const eras: ProtocolEra[] = ["legacy", "auto", "modern"];

interface Props {
  projectId: string;
  /** Null adds a server. */
  server: McpServer | null;
  /** This device's secret values for `server`. */
  secrets: Record<string, string>;
  onClose: (saved: McpServer | null) => void;
}

function Field({ label, error, children }: { label: string; error?: string | undefined; children: ReactNode }) {
  return (
    <div className="min-w-0 flex-1 text-sm">
      <label className="block">
        <span className="block truncate text-on-surface-variant">{label}</span>
        <span className="mt-1 block">{children}</span>
      </label>
      {error ? <span className={errorTextClass}>{error}</span> : null}
    </div>
  );
}

interface RowsProps {
  title: string;
  addLabel: string;
  headers: boolean;
  open: boolean;
  rows: ValueRow[];
  errors: Record<string, string>;
  onChange: (rows: ValueRow[]) => void;
}

const iconClass = "rounded-full p-2.5 hover:bg-surface-highest disabled:opacity-50";

function ValueRows({ title, addLabel, headers, open, rows, errors, onChange }: RowsProps) {
  const replace = (next: ValueRow) => onChange(rows.map((r) => (r.id === next.id ? next : r)));
  return (
    <details open={open}>
      <summary className="cursor-pointer truncate py-2 text-sm font-medium">{title}</summary>
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <input
                aria-label={`${title} key`}
                placeholder="Key"
                value={row.key}
                onChange={(e) => replace(renameRow(row, e.target.value, headers))}
                className={fieldClass}
              />
              {errors[`row-${row.id}`] ? <span className={errorTextClass}>{errors[`row-${row.id}`]}</span> : null}
            </div>
            <input
              aria-label={`${title} ${row.secret ? "secret value" : "value"}`}
              type={row.secret ? "password" : "text"}
              placeholder={row.missing ? "Missing on this device" : row.secret ? "Secret value" : "Value"}
              value={row.value}
              onChange={(e) => replace({ ...row, value: e.target.value })}
              className={`${fieldClass} min-w-0 flex-1`}
              autoComplete="off"
            />
            <button
              type="button"
              aria-label={row.secret ? "Stored on this device" : "Store as secret"}
              title={row.secret ? "Stored on this device" : "Store as secret"}
              disabled={headers && row.secret && isCredentialHeader(row.key)}
              onClick={() => replace({ ...row, secret: !row.secret })}
              className={iconClass}
            >
              {row.secret ? <Lock size={18} aria-hidden /> : <LockOpen size={18} aria-hidden />}
            </button>
            <button
              type="button"
              aria-label="Remove value"
              title="Remove value"
              onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
              className={iconClass}
            >
              <X size={18} aria-hidden />
            </button>
          </div>
        ))}
        <button type="button" className={`${textButtonClass} gap-1`} onClick={() => onChange([...rows, newRow()])}>
          <Plus size={16} aria-hidden />
          {addLabel}
        </button>
      </div>
    </details>
  );
}

/** Adds or edits a server. Saving never connects or launches it. */
export function ServerDialog({ projectId, server, secrets, onClose }: Props) {
  const [form, setForm] = useState<ServerForm>(() => formOf(server?.draft ?? null, secrets));
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const errors = submitted ? formErrors(form) : {};
  const set = <K extends keyof ServerForm>(key: K, value: ServerForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const stdio = form.transport === "stdio";

  const save = async () => {
    setSubmitted(true);
    if (Object.keys(formErrors(form)).length > 0) return;
    const { draft, plaintextHeaders, missingSecretKeys } = draftOf(form, server?.draft.args ?? []);
    setSaving(true);
    let result: Result<McpServer>;
    if (server === null) {
      result = await mcpCatalog.create(projectId, draft, plaintextHeaders);
    } else {
      // A running session would keep the old settings.
      const stopped = await useConnections.getState().disconnect(server.id);
      result = stopped.ok
        ? await mcpCatalog.update({
            projectId,
            serverId: server.id,
            draft,
            missingSecretKeys,
            confirmedPlaintextHeaders: plaintextHeaders,
          })
        : stopped;
    }
    // Also after errors: a save can fail after the database write.
    await refreshMcpServers(projectId);
    setSaving(false);
    if (result.ok) onClose(result.value);
    else showFailure(result.failure);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !saving && onClose(null)}
      title={server === null ? "Add MCP server" : "Edit MCP server"}
      width={640}
      actions={
        <>
          <button type="button" className={textButtonClass} disabled={saving} onClick={() => onClose(null)}>
            Cancel
          </button>
          <button type="submit" form="mcp-server-form" className={filledButtonClass} disabled={saving}>
            {saving ? "Saving…" : "Save server"}
          </button>
        </>
      }
    >
      <form
        id="mcp-server-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={saving} className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          <Field label="Server name" error={errors["name"]}>
            <input autoFocus value={form.name} onChange={(e) => set("name", e.target.value)} className={fieldClass} />
          </Field>
          <Field label="Transport">
            <select
              value={form.transport}
              onChange={(e) => set("transport", transports.find((t) => t === e.target.value) ?? "stdio")}
              className={fieldClass}
            >
              <option value="stdio">STDIO</option>
              <option value="http">Streamable HTTP</option>
              <option value="sse">SSE · Deprecated</option>
            </select>
          </Field>
          {stdio ? (
            <>
              <Field label="Command" error={errors["command"]}>
                <input
                  value={form.command}
                  placeholder="node"
                  onChange={(e) => set("command", e.target.value)}
                  className={`${fieldClass} font-mono`}
                />
              </Field>
              <Field label="Arguments (JSON array)" error={errors["args"]}>
                <input
                  value={form.args}
                  placeholder='["server.js"]'
                  onChange={(e) => set("args", e.target.value)}
                  className={`${fieldClass} font-mono`}
                />
              </Field>
              <Field label="Working directory (optional)">
                <input
                  value={form.cwd}
                  onChange={(e) => set("cwd", e.target.value)}
                  className={`${fieldClass} font-mono`}
                />
              </Field>
            </>
          ) : (
            <Field label="Server URL" error={errors["url"]}>
              <input
                value={form.url}
                placeholder="https://example.com/mcp"
                onChange={(e) => set("url", e.target.value)}
                className={`${fieldClass} font-mono`}
              />
            </Field>
          )}
          {form.transport === "sse" ? (
            <p className="text-sm">Deprecated HTTP+SSE transport. Use Legacy protocol mode.</p>
          ) : null}
          <div className="flex gap-4">
            <Field label="Protocol era">
              <select value={form.era} onChange={(e) => set("era", eras.find((x) => x === e.target.value) ?? "legacy")} className={fieldClass}>
                <option value="legacy">Legacy</option>
                <option value="auto">Auto</option>
                <option value="modern">Modern</option>
              </select>
            </Field>
            <Field label="Timeout (seconds)" error={errors["timeout"]}>
              <input
                inputMode="numeric"
                value={form.timeout}
                placeholder="Use app setting"
                onChange={(e) => set("timeout", e.target.value)}
                className={fieldClass}
              />
            </Field>
          </div>
          <ValueRows
            title="Environment variables"
            addLabel="Add variable"
            headers={false}
            open={stdio}
            rows={form.env}
            errors={errors}
            onChange={(rows) => set("env", rows)}
          />
          <ValueRows
            title="Headers"
            addLabel="Add header"
            headers
            open={!stdio}
            rows={form.headers}
            errors={errors}
            onChange={(rows) => set("headers", rows)}
          />
          <p className="text-sm text-on-surface-variant">
            Secret values stay on this device. Saving never connects or launches a server.
          </p>
        </fieldset>
      </form>
    </Dialog>
  );
}
