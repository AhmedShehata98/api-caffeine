import { isCredentialHeader } from "../../../lib/headers";
import type { HttpRequestDraft, RequestAuth } from "../../../lib/ipc/bindings/request";
import type { StreamMapping, StreamPreview } from "../../../lib/ipc/stream";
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

/** The protocols this version opens and edits, in the order of their tabs. */
export const availableProtocols = ["sse", "websocket"] as const satisfies readonly StreamProtocol[];

export const protocolLabels: Record<StreamProtocol, string> = { sse: "SSE", websocket: "WebSocket", webrtc: "WebRTC" };

export const isAvailable = (value: unknown): value is (typeof availableProtocols)[number] =>
  availableProtocols.some((p) => p === value);

/** The shape of `settings` this version writes. A newer one is shown but not changed. */
export const settingsVersion = 1;

export const defaultSilenceSeconds = 30;

/** How a message is written: `json` is checked as text, `base64` and `hex` are sent as bytes. */
export type MessageFormat = "text" | "json" | "base64" | "hex";

export const messageFormats: { value: MessageFormat; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "json", label: "JSON" },
  { value: "base64", label: "Base64" },
  { value: "hex", label: "Hex" },
];

/** A WebSocket message kept with its connection, and so shared with the project. */
export interface SavedMessage {
  id: string;
  name: string;
  format: MessageFormat;
  text: string;
  /** Sent after each connect, in the order of the list. */
  onConnect: boolean;
}

/** A user tested side by side with others, each over a socket of its own. */
export interface Participant {
  id: string;
  name: string;
  /** Used instead of the environment's variables of the same names. */
  variables: HttpRequestDraft["headers"];
}

export const maxParticipants = 4;

export const participantName = (participant: Participant, index: number): string =>
  participant.name.trim() || `User ${index + 1}`;

export const participantKey = (id: string, variable: string): string => `participant.${id}.${variable.trim()}`;

const secretVariable = /token|api[_-]?key|secret|password/i;

/** Named like a credential, or marked as one. */
export const isSecretVariable = (id: string, variable: string, secretKeys: readonly string[]): boolean =>
  secretVariable.test(variable) || secretKeys.includes(participantKey(id, variable));

export const defaultMaxMessageMb = 16;
export const defaultCloseCode = 1000;

/** A connection as the setup sheet edits it. `request.url` is the address. */
export interface ConnectionDraft {
  name: string;
  request: HttpRequestDraft;
  reconnect: boolean;
  silenceSeconds: number;
  /** WebSocket only: names offered to the server, separated by commas, as typed. */
  subprotocols: string;
  /** WebSocket only, as are the five below. */
  participants: Participant[];
  messages: SavedMessage[];
  /** 0: the app sends no pings. */
  pingSeconds: number;
  /** Sent as a message instead of a ping frame, for servers that need one. */
  pingText: string;
  maxMessageMb: number;
  /** What Disconnect closes with. */
  closeCode: number;
  /** Fields whose literal values stay on this device: `auth.token`, `header.x-api-key`. */
  secretKeys: string[];
  /** How the preview reads the messages. */
  mapping: StreamMapping;
}

export const emptyMapping = (preview: StreamPreview | null = null): StreamMapping => ({
  preview,
  text: "",
  title: "",
  level: "",
  values: [],
  sender: "",
  when: "",
  send: "",
});

export const previews: StreamPreview[] = ["answer", "notices", "values", "chat"];

function mappingFromJson(value: unknown): StreamMapping {
  const row = isRow(value) ? value : {};
  const values = Array.isArray(row["values"]) ? row["values"] : [];
  return {
    preview: previews.find((p) => p === row["preview"]) ?? null,
    text: optString(row, "text") ?? "",
    title: optString(row, "title") ?? "",
    level: optString(row, "level") ?? "",
    values: values.filter((v): v is string => typeof v === "string"),
    sender: optString(row, "sender") ?? "",
    when: optString(row, "when") ?? "",
    send: optString(row, "send") ?? "",
  };
}

export const mappingsEqual = (a: StreamMapping, b: StreamMapping): boolean =>
  a.preview === b.preview &&
  a.text === b.text &&
  a.title === b.title &&
  a.level === b.level &&
  a.sender === b.sender &&
  a.when === b.when &&
  a.send === b.send &&
  a.values.join("\n") === b.values.join("\n");

function participantsFromJson(value: unknown): Participant[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRow)
    .slice(0, maxParticipants)
    .map((row, index) => ({
      id: optString(row, "id") ?? String(index),
      name: optString(row, "name") ?? "",
      variables: keyValuesFromJson(row["variables"]),
    }));
}

function messagesFromJson(value: unknown): SavedMessage[] {
  if (!Array.isArray(value)) return [];
  // The keys are written in one order, so two copies of a list compare equal.
  return value.filter(isRow).map((row, index) => ({
    id: optString(row, "id") ?? String(index),
    name: optString(row, "name") ?? "",
    format: messageFormats.find((f) => f.value === row["format"])?.value ?? "text",
    text: optString(row, "text") ?? "",
    onConnect: row["onConnect"] === true,
  }));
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

export const subprotocolList = (text: string): string[] =>
  text
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");

export const emptyConnectionDraft = (name = ""): ConnectionDraft => ({
  name,
  request: emptyDraft(),
  reconnect: false,
  silenceSeconds: defaultSilenceSeconds,
  subprotocols: "",
  participants: [],
  messages: [],
  pingSeconds: 0,
  pingText: "",
  maxMessageMb: defaultMaxMessageMb,
  closeCode: defaultCloseCode,
  secretKeys: [],
  mapping: emptyMapping(),
});

export const connectionDraftsEqual = (a: ConnectionDraft, b: ConnectionDraft): boolean =>
  a.name === b.name &&
  a.reconnect === b.reconnect &&
  a.silenceSeconds === b.silenceSeconds &&
  a.subprotocols === b.subprotocols &&
  a.pingSeconds === b.pingSeconds &&
  a.pingText === b.pingText &&
  a.maxMessageMb === b.maxMessageMb &&
  a.closeCode === b.closeCode &&
  JSON.stringify(a.messages) === JSON.stringify(b.messages) &&
  JSON.stringify(a.participants) === JSON.stringify(b.participants) &&
  a.secretKeys.toSorted().join() === b.secretKeys.toSorted().join() &&
  mappingsEqual(a.mapping, b.mapping) &&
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

/** Every secret field with its value: the auth value, secret headers and participants' secret variables. */
export function secretFields(draft: ConnectionDraft): { key: string; value: string }[] {
  const auth = authSecret(draft.request.auth);
  const headers = draft.request.headers.flatMap((row) => {
    const name = row.key.trim();
    const secret = name !== "" && (isCredentialHeader(name) || draft.secretKeys.includes(headerKey(name)));
    return secret ? [{ key: headerKey(name), value: row.value }] : [];
  });
  const variables = draft.participants.flatMap(({ id, variables: rows }) =>
    rows
      .filter((row) => row.key.trim() !== "" && isSecretVariable(id, row.key, draft.secretKeys))
      .map((row) => ({ key: participantKey(id, row.key), value: row.value })),
  );
  return [...(auth ? [auth] : []), ...headers, ...variables];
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
    participants: draft.participants.map((participant) => ({
      ...participant,
      variables: participant.variables.map((row) => {
        const key = participantKey(participant.id, row.key);
        return keys.has(key) ? { ...row, value: change(key, row.value) } : row;
      }),
    })),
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
  const subprotocols = Array.isArray(settings["subprotocols"]) ? settings["subprotocols"] : [];
  return {
    id: reqString(row, "id"),
    projectId: reqString(row, "project_id"),
    protocol,
    version: optNumber(row, "version") ?? 1,
    editable: isAvailable(protocol) && optNumber(settings, "v") === settingsVersion,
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
      subprotocols: subprotocols.filter((p): p is string => typeof p === "string").join(", "),
      participants: participantsFromJson(settings["participants"]),
      messages: messagesFromJson(row["messages"]),
      pingSeconds: optNumber(settings, "pingSeconds") ?? 0,
      pingText: optString(settings, "pingText") ?? "",
      maxMessageMb: optNumber(settings, "maxMessageMb") ?? defaultMaxMessageMb,
      closeCode: optNumber(settings, "closeCode") ?? defaultCloseCode,
      secretKeys: secretKeys.filter((k): k is string => typeof k === "string"),
      mapping: mappingFromJson(row["preview"]),
    },
  };
}

/** The columns a draft is stored in. Literal secrets are emptied here, whatever the caller passes. */
export function toRow(draft: ConnectionDraft): Row {
  const { request, name, reconnect, silenceSeconds, subprotocols, secretKeys, mapping, messages, ...socket } =
    placeholders(draft);
  const { participants, pingSeconds, pingText, maxMessageMb, closeCode } = socket;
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
      subprotocols: subprotocolList(subprotocols),
      participants,
      pingSeconds,
      pingText,
      maxMessageMb,
      closeCode,
    },
    messages,
    secret_keys: secretKeys,
    preview: mapping,
  };
}

/** The state of a connection, drawn as a shape as well as a colour. */
export type StreamMark = "idle" | "connecting" | "live" | "reconnecting" | "failed";
