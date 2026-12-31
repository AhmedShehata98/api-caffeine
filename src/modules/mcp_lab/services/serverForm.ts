import type { McpServerDraft, ProtocolEra, Transport } from "../../../lib/ipc/mcp";
import { isCredentialHeader } from "../../../lib/headers";

export interface ValueRow {
  id: number;
  key: string;
  value: string;
  secret: boolean;
  /** Secret with no value on this device when the form opened. */
  missing: boolean;
}

export interface ServerForm {
  name: string;
  transport: Transport;
  command: string;
  url: string;
  args: string;
  cwd: string;
  timeout: string;
  era: ProtocolEra;
  env: ValueRow[];
  headers: ValueRow[];
}

let nextRow = 0;

export const newRow = (): ValueRow => ({ id: ++nextRow, key: "", value: "", secret: true, missing: false });

/** `local` holds this device's secret values, keyed `env.NAME` / `header.name`. */
export function formOf(draft: McpServerDraft | null, local: Record<string, string>): ServerForm {
  const rows = (values: Record<string, string>, prefix: string): ValueRow[] =>
    Object.entries(values).map(([key, stored]) => {
      const secretKey = `${prefix}${key}`;
      const secret = draft?.secretKeys.includes(secretKey) === true;
      const value = secret ? (local[secretKey] ?? "") : stored;
      return { id: ++nextRow, key, value, secret, missing: secret && value === "" };
    });
  return {
    name: draft?.name ?? "",
    transport: draft?.transport ?? "stdio",
    command: draft?.command ?? "",
    url: draft?.url ?? "",
    args: JSON.stringify(draft?.args ?? []),
    cwd: draft?.cwd ?? "",
    timeout: draft?.settings.timeoutSeconds?.toString() ?? "",
    era: draft?.settings.protocolEra ?? "legacy",
    env: rows(draft?.env ?? {}, "env."),
    headers: rows(draft?.headers ?? {}, "header."),
  };
}

function parseArgs(text: string): string[] | string {
  try {
    const args: unknown = JSON.parse(text);
    return Array.isArray(args) && args.every((a) => typeof a === "string") ? args : "Use an array of strings";
  } catch {
    return "Invalid JSON";
  }
}

function rowError(rows: ValueRow[], row: ValueRow, headers: boolean): string | null {
  if (row.key.trim() === "") return "Required";
  const name = (key: string) => (headers ? key.trim().toLowerCase() : key);
  return rows.filter((other) => name(other.key) === name(row.key)).length > 1 ? "Duplicate key" : null;
}

/** Field messages, keyed by field name or `row-<id>`. Rust checks the rest on save. */
export function formErrors(form: ServerForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.name.trim() === "") errors["name"] = "Required";
  if (form.transport === "stdio") {
    if (form.command.trim() === "") errors["command"] = "Required";
    const args = parseArgs(form.args);
    if (typeof args === "string") errors["args"] = args;
  } else if (form.url.trim() === "") {
    errors["url"] = "Required";
  }
  if (form.timeout !== "" && !/^\s*\+?0*[1-9]\d*\s*$/.test(form.timeout)) errors["timeout"] = "Use a positive number";
  for (const [rows, headers] of [
    [form.env, false],
    [form.headers, true],
  ] as const) {
    for (const row of rows) {
      const error = rowError(rows, row, headers);
      if (error) errors[`row-${row.id}`] = error;
    }
  }
  return errors;
}

/** Call only when `formErrors` is empty. `previousArgs` are kept for a URL server. */
export function draftOf(form: ServerForm, previousArgs: string[]) {
  const stdio = form.transport === "stdio";
  const args = stdio ? parseArgs(form.args) : previousArgs;
  const map = (rows: ValueRow[]) => Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const draft: McpServerDraft = {
    name: form.name,
    transport: form.transport,
    command: stdio ? form.command : null,
    url: stdio ? null : form.url,
    args: typeof args === "string" ? [] : args,
    cwd: form.cwd,
    env: map(form.env),
    headers: map(form.headers),
    secretKeys: [
      ...form.env.filter((r) => r.secret).map((r) => `env.${r.key}`),
      ...form.headers.filter((r) => r.secret).map((r) => `header.${r.key.toLowerCase()}`),
    ],
    settings: { protocolEra: form.era, timeoutSeconds: form.timeout === "" ? null : Number(form.timeout) },
  };
  return {
    draft,
    /** Headers the user chose to sync as typed. */
    plaintextHeaders: form.headers.filter((r) => !r.secret).map((r) => r.key),
    missingSecretKeys: [
      ...form.env.filter((r) => r.missing).map((r) => `env.${r.key}`),
      ...form.headers.filter((r) => r.missing).map((r) => `header.${r.key.trim().toLowerCase()}`),
    ],
  };
}

/** A credential header name switches its row to device-only storage. */
export function renameRow(row: ValueRow, key: string, headers: boolean): ValueRow {
  return { ...row, key, secret: row.secret || (headers && isCredentialHeader(key)) };
}
