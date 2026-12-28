# GraphQL requests: feature specification

_Status: slice 1 built, not yet merged · Last updated: 2026-12-28_

Progress and next steps: [FEATURE_HANDOFF.md](FEATURE_HANDOFF.md).

## 1. Goal

A developer can write, send and debug a GraphQL operation in the same collection as their HTTP requests, with help
from the server's schema.

GraphQL was a non-goal of the MVP (`docs/PRD.md` §4). This feature changes that; the PRD is updated with the first
code change.

## 2. Decisions

| # | Decision | Source |
| --- | --- | --- |
| D1 | GraphQL is a request type inside collections, marked with a `GQL` pill. No separate section | User, 2026-12-27 |
| D2 | The right pane switches between Response and Schema | User, 2026-12-27 |
| D3 | Scope: core, schema from a file, pipelines, click-to-build queries, subscriptions | User, 2026-12-27 |
| D4 | Frontend work starts after PR 8 (folder structure) is merged | User, 2026-12-27 |
| D5 | The type is chosen at creation and cannot change | Approved plan |
| D6 | A schema is loaded by a click, never while the URL is typed | Approved plan. Otherwise a token could go to a half-typed host |
| D7 | Stored in the `requests` table with `body_type = 'graphql'`; no new table | Approved plan |

### How other clients place GraphQL

| Client | Placement | Schema |
| --- | --- | --- |
| [Postman](https://learning.postman.com/docs/use/send-requests/protocols/graphql/graphql-client-interface) | Own request type; cannot be saved in a collection that has HTTP requests | Introspection, file, URL or workspace API; explorer builds queries |
| [Postman, HTTP body](https://learning.postman.com/docs/use/send-requests/protocols/graphql/graphql-http) | Body type of an HTTP request | Autocomplete from the schema |
| [Bruno](https://docs.usebruno.com/send-requests/graphql/overview) | Created from the collection menu | Not described on the pages read |
| [Insomnia](https://developer.konghq.com/insomnia/graphql/) | Request type or body type | Introspection, docs from a menu |
| [Yaak](https://yaak.app/docs/request-types/graphql-requests) | Request type | Introspection, can be switched off |

One API often has both kinds of request, so splitting them (Postman) costs the user more than it gives.

## 3. Requirements

### 3.1 Create and organise

- **FR-1** "New HTTP request" and "New GraphQL request" are in the sidebar `+ New` menu, the collection menu, the
  collection overview and the welcome screen. The tab bar `+` creates an HTTP request.
- **FR-2** GraphQL rows and tabs show a `GQL` pill where HTTP shows its method.
- **FR-3** Rename, duplicate, delete, filter, save, conflicts, roles and live updates work as for HTTP requests.
- **FR-4** A Postman collection with GraphQL requests is imported with query and variables.

### 3.2 Edit and send

- **FR-5** Request tabs: Query, Headers, Auth, Test. Variables is a resizable panel under the query.
- **FR-6** `{{variables}}` work in the URL, query, variables, headers and auth. They are filled in before the JSON body
  is built, and are not marked as syntax errors.
- **FR-7** With several operations in the document, a picker chooses which one runs. Without a choice nothing is sent.
- **FR-8** Variables must be a JSON object. Otherwise a message shows under the panel and nothing is sent.
- **FR-9** Large numbers in the variables are sent exactly as typed.
- **FR-10** Editor problems (syntax, unknown field, wrong argument) warn and never block sending.

### 3.3 Schema

- **FR-11** "Load schema" runs introspection with the request's own URL, headers, auth and proxy. The result is kept
  for the session, per endpoint and environment.
- **FR-12** The newer introspection fields are asked for first. If the server rejects them, the basic query runs once.
- **FR-13** A `.graphql` or introspection `.json` file can be used instead. It is kept on this device. Unknown
  directives are accepted.
- **FR-14** Schema docs can be searched and browsed from type to type, and show arguments, descriptions, deprecations,
  `@oneOf` inputs and links of custom scalars.
- **FR-15** With a schema, the editor completes and validates fields, arguments and types.
- **FR-16** Ticking a field adds it to the query and unticking removes it. Required arguments become variables. Undo
  works and comments stay.

### 3.4 Response

- **FR-17** The outcome comes from the body as well as the status: success, partial data, failed or not GraphQL.
- **FR-18** Errors have their own tab with a count, message, code, location and path. Clicking one jumps to the query or
  to the value in the response.

### 3.5 Pipelines

- **FR-19** A GraphQL request can be a pipeline step. Each variable can take a value from an earlier step.
- **FR-20** A "No GraphQL errors" check exists and is added to new GraphQL steps.

### 3.6 Subscriptions

- **FR-21** A subscription runs over WebSocket (`graphql-transport-ws`) and shows events as they arrive, newest 500 kept.
- **FR-22** The subscription URL and connection payload can be set when they differ from the request.
- **FR-23** Settings (proxy, certificates, headers) apply here too. A proxy is never bypassed.
- **FR-24** A closed connection says why, with Reconnect. It never reconnects by itself.

## 4. States and messages

| Situation | What the user sees | Sent? |
| --- | --- | --- |
| Syntax error, unknown field, wrong argument | Underlined in the editor | Yes |
| The query is empty | "Enter a query." | No |
| Variables are not a JSON object | "Variables must be a JSON object." under the panel | No |
| Several operations, none chosen | "Choose which operation to run." | No |
| Missing secret on this device | The existing notice with Open Environments | No |
| `errors`, no `data` | "GraphQL errors" chip; Errors tab opens | |
| `data` and `errors` | "Partial data · 2 errors" chip; Body stays open | |
| HTML or other reply | "This is not a GraphQL response." with the raw body and a hint to check the URL | |
| Schema not loaded | "Load schema" and "Import schema file" | |
| Introspection turned off | "This server does not share its schema." with "Import schema file" | |
| Introspection 401 or 403 | "The server refused access to the schema." with "Open Auth" | |
| Introspection timeout, DNS, too large, invalid | Its own message with Retry | |
| Subscription closed | Close code in plain words, with Reconnect | |

## 5. Protocol

- `POST` with JSON `{query, variables?, operationName?}`.
- Default headers `Content-Type: application/json` and
  `Accept: application/graphql-response+json, application/json;q=0.9`. The user's own headers win.
- HTTP 200 can carry `errors`. The draft also defines 294 for partial success.
- A reply without `data` is a request error (the operation did not run). A reply with `data` and `errors` ran in part.

Sources: [GraphQL over HTTP](https://http-spec.graphql.org/draft/),
[GraphQL September 2025](https://spec.graphql.org/September2025/),
[common HTTP errors](https://graphql.org/learn/debug-errors/),
[graphql-ws protocol](https://raw.githubusercontent.com/enisdenjo/graphql-ws/master/PROTOCOL.md).

## 6. Data

`requests.body_type = 'graphql'`, `requests.method = 'POST'`, and `requests.body` holds:

```json
{
  "query": "query Pet($id: ID!) { pet(id: $id) { name } }",
  "variables": "{ \"id\": \"{{petId}}\" }",
  "operationName": "Pet",
  "subscriptionUrl": "",
  "connectionPayload": ""
}
```

`variables` and `connectionPayload` are text, so unfinished JSON and `{{variables}}` survive a save.

**Older versions.** v2 and v3 up to 3.1.3 read an unknown `body_type` as "none" and write an empty body on save. A
database trigger refuses to change `body_type` away from `graphql`, so an older version cannot erase a query. It still
shows an empty body, and duplicating there gives an empty copy. The migration must reach the hosted database before a
version with GraphQL is released.

## 7. Not included

Older `subscriptions-transport-ws` servers, subscriptions over SSE, file uploads, `@defer` and `@stream`, persisted
queries, batching, and queries over GET.

## 8. Delivery

| Slice | Contents |
| --- | --- |
| 0 | This spec and the [mockups](mockups/index.html); the user reviews them |
| 1 | Core request: migration, Rust body and outcome, edit, save, send, Errors tab, Postman import |
| 2 | Schema: introspection, docs, file, autocomplete, validation |
| 3 | Click-to-build queries |
| 4 | Pipelines |
| 5 | Subscriptions |
