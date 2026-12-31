import type { Failure } from "../../../lib/failure";
import type {
  ApiKeyLocation,
  BodyType,
  HttpMethod,
  HttpRequestDraft,
  KeyValue,
  RequestAuth,
  RequestBody,
  ResponseMeta,
} from "../../../lib/ipc/bindings/request";
import { optBool, optNumber, optString, reqString, type Row } from "../../../lib/supabase/rows";
import { httpMethods } from "../constants/httpMethods";

export type { ApiKeyLocation, BodyType, HttpMethod, HttpRequestDraft, KeyValue, RequestAuth, RequestBody, ResponseMeta };

export const emptyDraft = (): HttpRequestDraft => ({
  method: "GET",
  url: "",
  params: [],
  headers: [],
  auth: { type: "none" },
  body: { type: "none", text: "", fields: [] },
  responseSchemaEnabled: false,
  responseSchemaSource: "",
});

export const emptyGraphqlBody = () => ({ variables: "", operationName: "", subscriptionUrl: "", connectionPayload: "" });

export const emptyGraphqlDraft = (): HttpRequestDraft => ({
  ...emptyDraft(),
  method: "POST",
  body: { type: "graphql", text: "", fields: [], graphql: emptyGraphqlBody() },
});

export const isGraphql = (draft: HttpRequestDraft): boolean => draft.body.type === "graphql";

/** What the pill beside a request shows. */
export const pillLabel = (draft: HttpRequestDraft): string => (isGraphql(draft) ? "GQL" : draft.method);

export const newRow = (key = "", value = ""): KeyValue => ({ key, value, enabled: true });

/** A saved request: a draft plus where it lives. Port of `SavedRequest`. */
export interface SavedRequest {
  id: string;
  collectionId: string;
  name: string;
  draft: HttpRequestDraft;
  position: number;
  /** Row version for optimistic concurrency (bumped by the database). */
  version: number;
}

export type SendState =
  | { kind: "idle" }
  /** `eventStream`: the reply is a stream of events, which may never end. */
  | { kind: "loading"; eventStream?: boolean }
  /** `schemaSource` is the schema the test ran with, to tell when the draft has changed since. */
  | { kind: "success"; response: ResponseMeta; schemaSource: string }
  | { kind: "failed"; failure: Failure; eventStream?: boolean };

/** An open request. Port of `RequestTab`. */
export interface RequestTab {
  id: string;
  name: string;
  draft: HttpRequestDraft;
  /** The draft as last saved, to tell what changed. `null` for a request never saved. */
  savedDraft: HttpRequestDraft | null;
  savedRequestId: string | null;
  savedVersion: number;
  collectionId: string | null;
  sendState: SendState;
}

export const isSaved = (tab: RequestTab): boolean => tab.savedRequestId !== null;

/** Two drafts are the same request. Fixed key order, so a string compare is enough. */
export function draftsEqual(a: HttpRequestDraft, b: HttpRequestDraft): boolean {
  return canonical(a) === canonical(b);
}

const rows = (list: KeyValue[]) => list.map((r) => [r.key, r.value, r.enabled]);

function canonical(d: HttpRequestDraft): string {
  return JSON.stringify([
    d.method,
    d.url,
    rows(d.params),
    rows(d.headers),
    d.auth.type,
    d.auth.type === "bearer" ? [d.auth.token] : [],
    d.auth.type === "basic" ? [d.auth.username, d.auth.password] : [],
    d.auth.type === "apiKey" ? [d.auth.name, d.auth.value, d.auth.location] : [],
    d.body.type,
    d.body.text,
    rows(d.body.fields),
    d.body.graphql
      ? [d.body.graphql.variables, d.body.graphql.operationName, d.body.graphql.subscriptionUrl, d.body.graphql.connectionPayload]
      : [],
    d.responseSchemaEnabled,
    d.responseSchemaSource,
  ]);
}

export const isDirty = (tab: RequestTab): boolean =>
  !draftsEqual(tab.draft, tab.savedDraft ?? (isGraphql(tab.draft) ? emptyGraphqlDraft() : emptyDraft()));

// ---- Database rows (port of `RequestRowMapper`) ---------------------------------------

const bodyTypes: readonly BodyType[] = ["none", "json", "formData", "urlEncoded", "raw", "graphql"];

const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

export function keyValuesFromJson(json: unknown): KeyValue[] {
  if (!Array.isArray(json)) return [];
  const out: KeyValue[] = [];
  for (const item of json) {
    if (!isRecord(item)) continue;
    const r = item;
    out.push({
      key: typeof r["key"] === "string" ? r["key"] : "",
      value: typeof r["value"] === "string" ? r["value"] : "",
      enabled: typeof r["enabled"] === "boolean" ? r["enabled"] : true,
    });
  }
  return out;
}

export function authFromJson(json: unknown): RequestAuth {
  if (!isRecord(json)) return { type: "none" };
  const r = json;
  const text = (key: string) => (typeof r[key] === "string" ? r[key] : "");
  switch (r["type"]) {
    case "bearer":
      return { type: "bearer", token: text("token") };
    case "basic":
      return { type: "basic", username: text("username"), password: text("password") };
    case "apiKey":
      return { type: "apiKey", name: text("name"), value: text("value"), location: r["location"] === "query" ? "query" : "header" };
    default:
      return { type: "none" };
  }
}

/** A body stored as one JSON object, for settings that keep it whole. Not for GraphQL. */
export function bodyFromJson(json: unknown): RequestBody {
  const r = isRecord(json) ? json : {};
  return {
    type: bodyTypes.find((t) => t === r["type"] && t !== "graphql") ?? "none",
    text: typeof r["text"] === "string" ? r["text"] : "",
    fields: keyValuesFromJson(r["fields"]),
  };
}

function tryDecode(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A GraphQL body is one JSON column: the query and the texts that go with it. */
function graphqlFromJson(bodyText: string): RequestBody {
  const decoded = tryDecode(bodyText);
  const r = isRecord(decoded) ? decoded : {};
  const text = (key: string) => (typeof r[key] === "string" ? r[key] : "");
  return {
    type: "graphql",
    text: isRecord(decoded) ? text("query") : bodyText,
    fields: [],
    graphql: {
      variables: text("variables"),
      operationName: text("operationName"),
      subscriptionUrl: text("subscriptionUrl"),
      connectionPayload: text("connectionPayload"),
    },
  };
}

export function toSavedRequest(row: Row): SavedRequest {
  const rawType = optString(row, "body_type");
  const type = bodyTypes.find((t) => t === rawType) ?? "none";
  const bodyText = optString(row, "body") ?? "";
  const isForm = type === "formData" || type === "urlEncoded";
  const method = httpMethods.find((m) => m === row["method"]) ?? "GET";
  return {
    id: reqString(row, "id"),
    collectionId: reqString(row, "collection_id"),
    name: reqString(row, "name"),
    position: optNumber(row, "position") ?? 0,
    version: optNumber(row, "version") ?? 1,
    draft: {
      method,
      url: optString(row, "url") ?? "",
      params: keyValuesFromJson(row["params"]),
      headers: keyValuesFromJson(row["headers"]),
      auth: authFromJson(row["auth"]),
      body:
        type === "graphql"
          ? graphqlFromJson(bodyText)
          : { type, text: isForm ? "" : bodyText, fields: isForm ? keyValuesFromJson(tryDecode(bodyText)) : [] },
      responseSchemaEnabled: optBool(row, "response_schema_enabled") ?? false,
      responseSchemaSource: optString(row, "response_schema_source") ?? "",
    },
  };
}

const rowsToJson = (list: KeyValue[]) => list.map((r) => ({ key: r.key, value: r.value, enabled: r.enabled }));

function authToJson(auth: RequestAuth): Row {
  switch (auth.type) {
    case "none":
      return { type: "none" };
    case "bearer":
      return { type: "bearer", token: auth.token };
    case "basic":
      return { type: "basic", username: auth.username, password: auth.password };
    case "apiKey":
      return { type: "apiKey", name: auth.name, value: auth.value, location: auth.location };
    default:
      return { type: "none" };
  }
}

/** The columns a draft is stored in. */
export function toRow(draft: HttpRequestDraft): Row {
  const { body } = draft;
  const isForm = body.type === "formData" || body.type === "urlEncoded";
  let stored: string | null;
  if (body.type === "none") stored = null;
  else if (isForm) stored = JSON.stringify(rowsToJson(body.fields));
  else if (body.type === "graphql") stored = JSON.stringify({ query: body.text, ...(body.graphql ?? emptyGraphqlBody()) });
  else stored = body.text;
  return {
    method: draft.method,
    url: draft.url,
    params: rowsToJson(draft.params),
    headers: rowsToJson(draft.headers),
    auth: authToJson(draft.auth),
    body_type: body.type,
    response_schema_enabled: draft.responseSchemaEnabled,
    response_schema_source: draft.responseSchemaSource,
    body: stored,
  };
}
