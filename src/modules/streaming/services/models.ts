import { isCredentialHeader } from "../../../lib/headers";
import type { HttpRequestDraft, RequestAuth } from "../../../lib/ipc/bindings/request";
import { isRow, optNumber, optString, reqString, type Row } from "../../../lib/supabase/rows";
import {
  authFromJson,
  bodyFromJson,
  draftsEqual,
  emptyDraft,
  httpMethods,
  keyValuesFromJson,
} from "../../requests/requests";

export type StreamProtocol = "sse" | "websocket" | "webrtc";

/** The shape of `settings` this version writes. A newer one is shown but not changed. */
export const settingsVersion = 1;

export const defaultSilenceSeconds = 30;

/** A connection as the setup sheet edits it. `request.url` is the address. */
export interface ConnectionDraft {
  name: string;
  request: HttpRequestDraft;
  reconnect: boolean;
  silenceSeconds: number;
  /** Fields whose literal values stay on this device: `auth.token`, `header.x-api-key`. */
  secretKeys: string[];
}

/** A connection saved in a project. Literal secret values are empty placeholders. */
export interface StreamConnection {
  id: string;
  projectId: string;
  protocol: StreamProtocol;
  version: number;
  /** False: another protocol, or saved by a newer version of the app. */
  editable: boolean;
  draft: ConnectionDraft;
}

export const emptyConnectionDraft = (name = ""): ConnectionDraft => ({
  name,
  request: emptyDraft(),
  reconnect: false,
  silenceSeconds: defaultSilenceSeconds,
  secretKeys: [],
});

export const connectionDraftsEqual = (a: ConnectionDraft, b: ConnectionDraft): boolean =>
  a.name === b.name &&
  a.reconnect === b.reconnect &&
  a.silenceSeconds === b.silenceSeconds &&
  a.secretKeys.toSorted().join() === b.secretKeys.toSorted().join() &&
  draftsEqual(a.request, b.request);

/** A value that only names a variable, with or without `Bearer`, is safe to share. */
const variableOnly = /^(bearer\s+)?\{\{[^{}]+\}\}$/i;

export const isVariableReference = (value: string): boolean => variableOnly.test(value.trim());

export const headerKey = (name: string): string => `header.${name.trim().toLowerCase()}`;

type AuthSecret = { key: string; value: string } | null;

function authSecret(auth: RequestAuth): AuthSecret {
  switch (auth.type) {
    case "bearer":
      return { key: "auth.token", value: auth.token };
    case "basic":
      return { key: "auth.password", value: auth.password };
    case "apiKey":
      return { key: "auth.value", value: auth.value };
    default:
      return null;
  }
}

/** Every secret field of the request with its value: the auth value and the secret headers. */
export function secretFields(draft: ConnectionDraft): { key: string; value: string }[] {
  const auth = authSecret(draft.request.auth);
  const headers = draft.request.headers.flatMap((row) => {
    const name = row.key.trim();
    const secret = name !== "" && (isCredentialHeader(name) || draft.secretKeys.includes(headerKey(name)));
    return secret ? [{ key: headerKey(name), value: row.value }] : [];
  });
  return auth ? [auth, ...headers] : headers;
}

/** The draft with `change` applied to the value of every secret field. */
export function mapSecrets(draft: ConnectionDraft, change: (key: string, value: string) => string): ConnectionDraft {
  const keys = new Set(secretFields(draft).map((field) => field.key));
  const { auth, headers } = draft.request;
  const current = authSecret(auth);
  let next: RequestAuth = auth;
  if (current) {
    const value = change(current.key, current.value);
    if (auth.type === "bearer") next = { ...auth, token: value };
    else if (auth.type === "basic") next = { ...auth, password: value };
    else if (auth.type === "apiKey") next = { ...auth, value };
  }
  return {
    ...draft,
    request: {
      ...draft.request,
      auth: next,
      headers: headers.map((row) => {
        const key = headerKey(row.key);
        return keys.has(key) ? { ...row, value: change(key, row.value) } : row;
      }),
    },
  };
}

/** The draft without literal secrets, so none can reach the database. */
export const placeholders = (draft: ConnectionDraft): ConnectionDraft =>
  mapSecrets(draft, (_, value) => (isVariableReference(value) ? value : ""));

const protocols: StreamProtocol[] = ["sse", "websocket", "webrtc"];

export function toConnection(row: Row): StreamConnection {
  const protocol = protocols.find((p) => p === row["protocol"]);
  if (!protocol) throw new Error("Unexpected response.");
  const settings = isRow(row["settings"]) ? row["settings"] : {};
  const secretKeys = Array.isArray(row["secret_keys"]) ? row["secret_keys"] : [];
  return {
    id: reqString(row, "id"),
    projectId: reqString(row, "project_id"),
    protocol,
    version: optNumber(row, "version") ?? 1,
    editable: protocol === "sse" && optNumber(settings, "v") === settingsVersion,
    draft: {
      name: reqString(row, "name"),
      request: {
        ...emptyDraft(),
        method: httpMethods.find((m) => m === settings["method"]) ?? "GET",
        url: optString(row, "url") ?? "",
        params: keyValuesFromJson(settings["params"]),
        headers: keyValuesFromJson(settings["headers"]),
        auth: authFromJson(settings["auth"]),
        body: bodyFromJson(settings["body"]),
      },
      reconnect: settings["reconnect"] === true,
      silenceSeconds: optNumber(settings, "silenceSeconds") ?? defaultSilenceSeconds,
      secretKeys: secretKeys.filter((k): k is string => typeof k === "string"),
    },
  };
}

/** The columns a draft is stored in. Literal secrets are emptied here, whatever the caller passes. */
export function toRow(draft: ConnectionDraft): Row {
  const { request, name, reconnect, silenceSeconds, secretKeys } = placeholders(draft);
  return {
    name,
    url: request.url,
    settings: {
      v: settingsVersion,
      method: request.method,
      params: request.params,
      headers: request.headers,
      auth: request.auth,
      body: request.body,
      reconnect,
      silenceSeconds,
    },
    secret_keys: secretKeys,
  };
}

/** The state of a connection, drawn as a shape as well as a colour. */
export type StreamMark = "idle" | "connecting" | "live" | "reconnecting" | "failed";
