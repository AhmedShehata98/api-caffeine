import type { McpServerDraft, ProtocolEra, Transport } from "../../../lib/ipc/mcp";
import { isRow, optNumber, optString, reqString, type Row } from "../../../lib/supabase/rows";

/** A server saved in a project. Secret values in the draft are empty placeholders. */
export interface McpServer {
  id: string;
  projectId: string;
  position: number | null;
  draft: McpServerDraft;
}

const transports: Transport[] = ["stdio", "http", "sse"];
const eras: ProtocolEra[] = ["legacy", "auto", "modern"];

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) throw new Error("Unexpected response.");
  return value;
}

function stringMap(value: unknown): Record<string, string> {
  if (!isRow(value)) throw new Error("Unexpected response.");
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => {
      if (typeof v !== "string") throw new Error("Unexpected response.");
      return [key, v];
    }),
  );
}

export function toServer(row: Row): McpServer {
  const transport = transports.find((t) => t === row["transport"]);
  if (!transport) throw new Error("Unexpected response.");
  const settings = isRow(row["settings"]) ? row["settings"] : {};
  return {
    id: reqString(row, "id"),
    projectId: reqString(row, "project_id"),
    position: optNumber(row, "position"),
    draft: {
      name: reqString(row, "name"),
      transport,
      command: optString(row, "command"),
      url: optString(row, "url"),
      args: strings(row["args"]),
      cwd: optString(row, "cwd"),
      env: stringMap(row["env"]),
      headers: stringMap(row["headers"]),
      secretKeys: strings(row["secret_keys"]),
      settings: {
        protocolEra: eras.find((e) => e === settings["protocolEra"]) ?? "legacy",
        timeoutSeconds: optNumber(settings, "timeoutSeconds"),
      },
    },
  };
}

/** The draft with every secret value emptied, so none can reach the database. */
export function placeholders(draft: McpServerDraft): McpServerDraft {
  const blank = (values: Record<string, string>, prefix: string) =>
    Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, draft.secretKeys.includes(`${prefix}${k}`) ? "" : v]),
    );
  return { ...draft, env: blank(draft.env, "env."), headers: blank(draft.headers, "header.") };
}

/** Credential headers are stored on this device by default. Twin of the Rust rule. */
export function isCredentialHeader(name: string): boolean {
  const key = name.toLowerCase();
  return (
    ["authorization", "proxy-authorization", "cookie", "x-api-key"].includes(key) || /-(token|key|secret)$/.test(key)
  );
}
