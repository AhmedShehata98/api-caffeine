# Streaming: implementation plan

_Status: accepted for release 1, slices 0 to 9 built and checked on Windows, not released · Last updated: 2026-12-29_

Related: [PRD](PRD.md) · [Backlog](BACKLOG.md) · [UX specification](UI_UX_SPEC.md) · [Handoff](FEATURE_HANDOFF.md) ·
[Architecture](../../ARCHITECTURE.md) · [Coding rules](../../../agents.md)

This file says **how** Streaming is built. The PRD says what, the backlog says when a story is done. If they disagree
with this file, they win. Release 1 (SSE) is planned in detail, releases 2 to 5 as structure only: refine each one after
the release before it.

## 1. Architecture in one page

```
┌──────────────────────────── Webview ────────────────────────────┐
│ app-shell: nav rail, route, StreamingHost, unsavedWork, wiring  │
│ modules/streaming                                               │
│   screens ─► components ─► hooks ─► store and services          │
│   catalog (TanStack Query)      live sessions, rows (Zustand)   │
└──────────┬──────────────────────────────┬───────────────────────┘
           │ repository                   │ src/lib/ipc/stream.ts
           ▼                              ▼
       Supabase                 commands/streaming.rs (thin)
   stream_connections                     ▼
   settings, placeholders       crates/core/src/stream/
                                  registry ─► session ─► http.rs, sse.rs ─► server
                                                 │
                                                 ▼
                                  traffic log: every message, sanitized
                                  tick ─► UI pulls rows ─► UI asks for one message
```

**One rule carries the design: Rust owns the traffic, the webview owns the view.** Rust connects, parses, stores and
reads fields out of messages. The webview gets small rows and folds them into Flow, chat bubbles or an answer. This is what
MCP Lab's monitor and the response bodies already do, and it is what ARCHITECTURE.md §5 asks for.

## 2. Entry gate

Release 1 (SSE) starts now (owner, 2026-12-29). It needs no WebSocket. Release 2 still waits for GraphQL slice 5, whose
engine must meet §9. The prototype test with developers is skipped, with the risk accepted. The code facts in §3 were checked
against commit `d07d1f5` (version 3.2.1). SP-1 is done before slice 2 and its numbers go to §10.

## 2.1 Corrections found against the code

These win over the sections below.

| # | Gap | Correction |
| --- | --- | --- |
| C1 | `stream_connect` gets values and missing names, but not which values are secret | Add `secretNames`; `activeEnvironmentSnapshot` returns them |
| C2 | `Sanitizer::frame` rewrites JSON and masks the server's own text | Add `Sanitizer::known`, which replaces known secret values only. `headers()` for headers, `text()` for the shown URL |
| C3 | Secret commands in slice 1 need the scope | Slice 1 adds a small `stream/registry.rs` and `stream_set_scope` |
| C4 | The new table in `realtimeTables` would reach released builds | `streamingEnabled` in `src/lib/features.ts` gates the realtime table, audit filter, nav entry and host. Routes are always registered |
| C5 | Mapping and preview items have no use before slice 6 | Left out until then |
| C6 | ts-rs turns `u64` into `bigint` | `#[ts(type = "number")]` |
| C7 | An empty password looks like "not set on this device" | An auth key enters `secret_keys` only if a value was typed |
| C8 | Two headers with one name share a key | Lower-case keys; a secret header that appears twice is refused on save |
| C9 | A clean end was always "closed" | With reconnect on, it reconnects; only 204, an error status or a wrong type stops it |
| C10 | The URL constraint misses `user:pw@host` without a scheme | `url !~* '^([a-z][a-z0-9+.-]*://)?[^/?#]*@'`, checked in `service.ts` too |
| C11 | Real sockets and a paused clock do not mix | Short timeouts in tests; retry floor and default in a `Timing` struct |

## 3. What exists, and what has to change

| Need | Existing code | Change |
| --- | --- | --- |
| Variables, auth, headers, body into a request | `request.rs` `prepare` | None. But it reports undefined variables **only in the URL**; elsewhere `{{token}}` is sent as text. Streaming checks all sent texts itself (make `sent_texts` `pub(crate)`) |
| Missing secrets | `request::missing_secret_failure` | None |
| HTTP client, proxy, redirects | `http.rs` `build_client`, `send_following` | Add `open(request, settings, options)`, which returns the response before its body. `build_client` takes the read timeout as a value, because today it cuts a silent stream (PRD R2) |
| Reason for a network failure | `http.rs` `map_error` returns only a sentence | Split into `classify(error) -> NetworkProblem` and the sentences. The sentences stay the same |
| SSE reader | `mcp/sse.rs` | Move to `crates/core/src/sse.rs`. Add a recording mode: comments, raw text, invalid UTF-8 replaced instead of ending the stream. MCP keeps the strict mode, and its tests stay unchanged |
| Masking secrets | `mcp/sanitizer.rs` | Used as it is |
| Device secrets | `mcp/secrets.rs` | Move the read and write to `item_secrets.rs` with a key prefix; `mcp/secrets.rs` calls it with its own prefix, so stored keys do not change |
| Sessions tied to account and project | `mcp/registry.rs`, `McpLabHost`, `store/connections.ts` | Same pattern, new code: MCP's registry also handles approvals and processes |
| Tick, then pull | `mcp/monitor.rs`, `store/monitorTicks.ts` | Same pattern |
| Rows in a long list | `Rows` in `MonitorView.tsx` | Same technique. Flow has one open row, so its height is added below it. No new package |
| Project table with roles, versions, audit | `mcp_servers` migrations | Same statements for the new table |
| Save conflicts and live updates | `requests` and `environments`, **not** `mcp_lab`, which has neither | Copy the pattern of `saveFlow.ts` and `cache.ts` |
| cURL | `import.rs` `parse_curl`, `lib/ipc/import.ts` | None |
| Setup editors | `UrlField`, `MethodMenu`, `KeyValueTable`, `AuthTab`, `BodyTab` in `requests` | Export them from `requests.ts`, as `graphql` does with its editor. `KeyValueTable` gets an optional secret column. The "This request…" texts become props |

## 4. Decisions

Accepted by the owner on 2026-12-29.

| # | Decision | Why |
| --- | --- | --- |
| P1 | One module, `streaming`, for all protocols. Its `components/` has `kebab-case` subfolders by area | The layout, traffic and previews are shared (PRD D1, UX §1). About 30 components in one folder are hard to read |
| P2 | Rust keeps the messages. The UI gets a **tick**, then pulls rows after the last one it has | A slow UI gets larger pages instead of a growing queue. With another section open it pulls nothing, but counters still update |
| P3 | Field paths are read in Rust, once per message. Folding (answer, bubbles, lanes, rewind) is pure TypeScript | Large JSON stays out of the webview; the folds are quick to test and to rewind |
| P4 | The id of a connection is a UUID made by the app **before** it is saved, and becomes the row id | Viewers and new connections can connect without saving. Saving while live changes nothing in Rust |
| P5 | `stream_connect` fails only when nothing was tried (limits, unknown scope). Everything else is a status event with a typed `StreamProblem` | One path for first connect, reconnect and loss. The UI picks heading and action from the type, never from text |
| P6 | Rust owns reconnecting | `retry` and `Last-Event-ID` belong to the reader. A sleeping webview must not change the timing |
| P7 | A literal secret stays on the device; a value that is only a `{{variable}}`, with or without `Bearer`, is synced | Colleagues then see `{{token}}` and can connect with their own value. Auth values and credential headers are secret by default |
| P8 | A practice connection has the address `practice:<example>`. Rust starts the server and fills in the port | The port changes each time, so it cannot be saved |
| P9 | The practice server is written on `tokio::net`, without a web framework | It answers only our own client. Review at SP-4, when Socket.IO polling needs more |
| P10 | `requests` never imports `streaming`. "Open in Streaming" goes through `src/lib/workspace.ts` and `wiring.ts` | `streaming` imports `requests` for its editors, so the other direction would be a cycle |
| P11 | `settings` carries `v: 1`. A row with a newer version, or an unknown protocol, can be seen but not edited | Older apps must not overwrite what newer ones saved. GraphQL needed a trigger for this |
| P12 | No streaming preference file in release 1. Last connection and pane width live in memory | No requirement asks for more |
| P13 | **Confirmed:** `ConnectedButtonGroup`, the secondary container for selected chips and the rounded panes stay inside the module | Owner, 2026-12-29. `SegmentedControl` and the guidelines do not change |
| P14 | **Confirmed:** GraphQL slice 5 builds the WebSocket engine | Follows from the order chosen on 2026-12-29 |
| P15 | Until release 1 is complete, the nav entry and route exist only in development builds (`import.meta.env.DEV`) | Slices can go to `main` without showing half a section in a release |

## 5. Structure

Files marked with a release number come later. Create nothing before a slice needs it.

### Rust

```
src-tauri/crates/core/src/
├── sse.rs                 # moved from mcp/, strict and recording mode
├── item_secrets.rs        # device secrets of one item, by key prefix
├── http.rs                # + open(), classify(), read timeout as a value
├── websocket.rs           # from GraphQL slice 5 (§9)
└── stream/
    ├── mod.rs             # limits and exports
    ├── model.rs           # target, status, row, problem: the types that cross to the UI
    ├── prepare.rs         # variables and secrets into a request; names what is missing
    ├── registry.rs        # scope, live sessions, kept logs, shutdown
    ├── session.rs         # state machine: connect, live, reconnect, end
    ├── sse_client.rs      # one attempt: open, check the reply, read events
    ├── problem.rs         # why it failed, from status, type and NetworkProblem
    ├── log.rs             # ring of messages, rows, search
    ├── path.rs            # $.a.b[0]: parse, read, suggest
    ├── project.rs         # message and mapping into a preview item
    ├── llm.rs             # OpenAI, Anthropic and Gemini formats
    ├── practice/          # mod.rs (server life), http.rs, sse.rs; chat.rs (2)
    ├── checks.rs          # (3)
    ├── socketio/          # (2)
    └── webrtc/            # (4)
src-tauri/crates/core/tests/
├── stream_sse.rs          # against a real local server
├── stream_practice.rs
└── fixtures/              # llm/*.txt: saved streams; sse_load.mjs: speed test server
src-tauri/src/commands/streaming.rs
```

### Frontend

```
src/lib/ipc/stream.ts                  # typed wrappers; bindings/stream.ts is generated
src/modules/streaming/
├── streaming.ts                       # public API
├── screens/
│   ├── routes.tsx                     # /streaming, /streaming/$protocol, /streaming/$protocol/$connectionId
│   ├── StreamingHomeScreen.tsx        # S1
│   └── ConnectionScreen.tsx           # S2 to S9
├── components/
│   ├── StreamingHost.tsx              # scope and pulling; shows nothing
│   ├── ConnectedButtonGroup.tsx
│   ├── StatusMark.tsx                 # ring, filled, square
│   ├── home/                          # AddressField, PracticeCards, ConnectionList
│   ├── connection-bar/                # ConnectionBar, ConnectionSwitcher, Wave, DisconnectButton
│   ├── traffic/                       # TrafficPane, FlowList, FlowRow, RawList, MessageDetail, SendBar (2)
│   ├── previews/                      # AnswerPreview, NoticesPreview, ValuesPreview, ReadyView, ProblemView
│   └── setup/                         # SetupSheet, FieldsSheet and one file for each section
├── hooks/                             # useStreamConnections, useStreamSession, useVisibleRows, useWindowedRows
├── constants/                         # protocols, limits, practice examples, availability
├── store/
│   ├── drafts.ts                      # opened connections and their unsaved edits
│   ├── sessions.ts                    # status, handshake and counters for each connection
│   ├── traffic.ts                     # rows for each connection
│   └── view.ts                        # selection, rewind moment, filters, last opened
└── services/
    ├── models.ts                      # types, row conversion, placeholders
    ├── repository.ts, supabaseRepository.ts, service.ts, instance.ts, cache.ts, controller.ts
    ├── saveFlow.ts                    # save, conflict, viewer
    ├── connect.ts                     # connect, disconnect, pull rows after a tick
    ├── address.ts                     # what a pasted text is
    ├── timeline.ts                    # rewind, silences, wave
    ├── flow.ts, answer.ts, notices.ts, values.ts   # rows into what is drawn
    └── problemText.ts                 # heading and action for each problem
```

Public API, and nothing else: `streamingRoutes`, `streamingPath`, `streamingEnabled`, `StreamingHost`,
`applyStreamConnectionChange`, `liveStreamCount`, `unsavedStreamCount`, `discardStreamDrafts`, `openInStreaming`.

`streaming` imports the public files of `auth`, `project`, `environments` and `requests`. Only `app-shell` imports `streaming`.
`src/test/architecture.test.ts` checks this without changes.

### App shell

| File | Change |
| --- | --- |
| `nav-rail/services/destinations.ts` | "Streaming" between MCP Lab and Settings, with P15 |
| `router.tsx` | The module's routes |
| `AppShell.tsx` | `StreamingHost` beside `McpLabHost` |
| `WorkspaceLiveData.tsx` | `applyStreamConnectionChange` |
| `unsavedWork.ts` | Unsaved connections, and a sentence for live ones that will be closed. This covers project switch, sign-out, close and update |
| `wiring.ts` | Discard drafts on project switch and account change; connect "Open in Streaming" (P10) |
| `ProjectAccessGuard.tsx` | Discard drafts when access is removed, as for environments |
| `navigationMotion.ts` | Depth inside Streaming: home, then connection |

`src/lib/realtime/projectRealtime.ts` gets the new table, and `audit/constants/entityTypes.ts` gets `stream_connection`.

## 6. Contracts

### 6.1 Commands

Each one follows the [checklist](../../ARCHITECTURE.md#adding-a-tauri-command): `build.rs`, capability, binding, wrapper.

| Command | Does |
| --- | --- |
| `stream_set_scope(userId, projectId)` | Ends every session and drops every log, then opens the new scope |
| `stream_connect(target, values, missingSecrets, events)` | Starts a session and returns its number. Clears the log of the attempt before |
| `stream_disconnect(id)` | Ends the session. The log stays, so rewind still works |
| `stream_forget(id)` | Ends the session and drops the log |
| `stream_rows(id, session, after, limit)` | A page of rows after a sequence number, with the first one still kept |
| `stream_message(id, session, sequence, view)` | One message as raw bytes: `raw` or `pretty` |
| `stream_search(id, session, text)` | Sequence numbers that contain the text, also beyond the extract |
| `stream_set_mapping(id, session, mapping)` | Uses other field paths and returns the preview items again |
| `stream_suggest_fields(id, session, preview)` | Paths with a sample value |
| `stream_read_secrets`, `stream_write_secrets` | Values of one saved connection, for the setup sheet |

### 6.2 Types

```rust
/// What to connect to. Typed secret values are filled in; empty ones come from the device.
pub struct StreamTarget {
    pub id: String,               // UUID, made by the app
    pub project_id: String,
    pub secret_keys: Vec<String>, // header.authorization, auth.token
    pub kind: TargetKind,         // Sse { request: HttpRequestDraft, reconnect: bool }
    pub mapping: Mapping,
}

pub enum StreamEvent {
    Status { session: u64, status: StreamStatus },
    /// Something new. At most one each 50 ms.
    Tick { session: u64, head: u64, sent: u64, received: u64 },
}

pub enum StreamStatus {
    Connecting,
    Live { handshake: Handshake },
    Reconnecting { attempt: u32, delay_ms: u64, problem: StreamProblem },
    Closed { by: ClosedBy },            // User, Server, or ServerAskedToStop (204)
    Lost { problem: StreamProblem },    // was live
    Failed { problem: StreamProblem },  // was never live
}

pub struct StreamProblem {
    pub reason: ProblemReason,
    pub message: String,
    pub reply: Option<ServerReply>,     // status, headers, first 64 KB of the body
}

pub enum ProblemReason {
    NotAStream, Unauthorized, HttpStatus, HostNotFound, NoAnswer, TimedOut, Certificate,
    Proxy, MissingVariable, MissingSecret, InvalidAddress, MessageTooLarge, ConnectionLost,
}

pub struct StreamRow {
    pub sequence: u64,
    pub at_ms: u64,                     // since the session began
    pub participant: u8,                // 0 in release 1
    pub direction: Direction,
    pub kind: RowKind,                  // Message, Comment, Drop, Wait, Resume
    pub event: Option<String>,
    pub event_id: Option<String>,
    pub retry_ms: Option<u32>,
    pub size: u64,
    pub extract: String,                // one line, at most 200 characters
    pub item: Option<PreviewItem>,      // None: does not fit the preview
}

pub enum PreviewItem {
    Answer { text: String, reasoning: String, usage: Option<Usage>, end: bool },
    Notice { title: String, text: String, level: Option<String> },
    Values { points: Vec<(String, f64)> },
}
```

They derive `serde` traits and `TS`, with names that start with `Stream` in `bindings/stream.ts`. Drops and waits are rows
too, so Flow, Raw, the wave and rewind need only one list.

### 6.3 Session

```
            connect
  idle ───────────────► connecting ──► live ──► closed   user, or server (204, end of stream)
                            │            │
                            ▼            ▼
                         failed        lost ──► reconnecting ──► live
                                      (off)        │ (on)
                                                   └──► failed   the server answered with an error
```

- **Reconnect** waits for the last `retry`, else 3 s, never under 500 ms. It sends `Last-Event-ID` if one was seen. 204 stops it. Another status or type stops it with its problem; a network error tries again.
- **First answer:** limited by the timeout in Settings. After that there is no read limit; the UI shows the silence (FR-32).
- **End of stream:** closed by the server. An AI answer without its end marker is "Ended early" (ST-6), which the preview decides.
- **Compression:** ask for `identity` unless the user set `Accept-Encoding`. A compressed reply is a problem that names the encoding.
- **Proxy:** the one from Settings, never bypassed, also for a `localhost` address the user typed. Only `practice:` goes direct. With a proxy set, a failed connection is reported as a proxy problem.
- **Cancel:** a `CancellationToken` for each session, checked while connecting, reading and waiting. No lock is held across an `.await`.

### 6.4 Limits

| Limit | Value | Source |
| --- | --- | --- |
| Live connections | 10 | BR-6 |
| Kept logs, live or closed | 10; the oldest closed one goes first | New, so that closed connections do not fill the memory |
| Messages and bytes for each log | 5,000 and 50 MB | FR-13 |
| One message | 16 MB; the setting to change it comes with release 2 | NFR-4 |
| Tick interval | 50 ms, to be set by SP-1 | NFR-3 |
| Text in one preview item | 64 KB, marked when cut | New |

Ten full logs are 500 MB. NFR-2 (300 MB) is about one. SP-1 measures one and three, then the owner decides on a total.

### 6.5 Table

```sql
create table public.stream_connections (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    protocol text not null check (protocol in ('sse', 'websocket', 'webrtc')),
    name text not null check (length(btrim(name)) between 1 and 255),
    url text not null default '',
    settings jsonb not null default '{"v": 1}'::jsonb,
    messages jsonb not null default '[]'::jsonb,
    preview jsonb not null default '{}'::jsonb,
    checks jsonb not null default '[]'::jsonb,
    secret_keys jsonb not null default '[]'::jsonb,
    version integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint stream_connections_url check (url !~* '^([a-z][a-z0-9+.-]*://)?[^/?#]*@'),
    constraint stream_connections_json check (
        jsonb_typeof(settings) = 'object' and jsonb_typeof(messages) = 'array'
        and jsonb_typeof(preview) = 'object' and jsonb_typeof(checks) = 'array'
        and jsonb_typeof(secret_keys) = 'array'
        and not jsonb_path_exists(secret_keys, '$[*] ? (@.type() != "string")')
    )
);
```

The same migration adds: an index on `project_id`; Row Level Security with the four `has_project_access` policies; the
triggers `set_updated_at`, `trg_20_lock_project`, `trg_30_bump_version` and `audit_change('stream_connection')`; and the table in the
`supabase_realtime` publication. A rollback script goes to `supabase/rollback/`.

- All three protocols are allowed from the start, so later releases need no new constraint.
- `settings` for SSE: `v`, `method`, `params`, `headers`, `auth`, `body`, `reconnect`, `silenceSeconds`.
- `placeholders()` empties secret values in the repository too, whatever the caller passes, as in `mcp_lab`.
- Device secrets: `stream-secrets:<user id>:<connection id>`, a JSON object from secret key to value.
- **A literal secret in a URL parameter is synced**, as with HTTP requests. The setup sheet warns about names like `token` or `api_key` and points to "API key, Query params", which stays on the device.

## 7. Security

| Risk | Control |
| --- | --- |
| Secrets in rows, search, copy | The sanitizer runs before a message enters the log, so no reader can see them. `StreamTarget` has no `Debug` |
| Secrets in Supabase or the audit log | Placeholders; the audit trigger writes column names only |
| Content of messages (FR-23) | Drawn as text. No HTML, no Markdown, no images. Links go through `open_external` after a click. The CSP does not change |
| Another website calls the practice server | `127.0.0.1` only, random port, random token in the path, `Host` checked, no CORS headers. It stops with the last practice connection |
| A session outlives its account or project | Rust owns the scope and ends the sessions itself. The app's exit calls `shutdown`, as for MCP |
| The webview reads another user's secrets | Rust uses the user of the open scope, never one sent by the UI, and accepts only UUIDs |
| A server sends endless data in one event | The size limit is checked while reading |

## 8. Release 1, slice by slice

One branch and one pull request for each slice, from an up-to-date `main`. Each ends with the checks in
[agents.md](../../../agents.md#commands) green. Slices 4, 7 and 8 need only the ones named, so they can move.

| # | Slice | Stories | Needs |
| --- | --- | --- | --- |
| 0 | Speed spike, not merged | SP-1 | – |
| 1 | Table and catalog | ST-2 (data) | – |
| 2 | SSE engine | ST-3, ST-8, ST-9 (core) | 0 |
| 3 | Section, setup and Raw | ST-1 to ST-4, ST-8, ST-9 | 1, 2 |
| 4 | Practice server | ST-5 | 3 |
| 5 | Flow | ST-30 | 3 |
| 6 | AI answer and Fields | ST-6, ST-7 | 3 |
| 7 | Wave and rewind | ST-10 | 5, 6 |
| 8 | Notifications, live values, Open in Streaming | ST-11, ST-12 | 6 |
| 9 | Finish | NFR-1 to NFR-8 | all |

### Slice 0: speed spike
`spike/streaming-speed`. A release build, a task that makes 1,000 rows a second for 60 s, and a plain windowed list. Compare
tick and pull with pushing batches through the channel, at 16, 50 and 100 ms. Record the longest UI block, memory and delay.
**Done when** the numbers and the chosen interval are in §10. If P2 loses, change P2 before slice 2.

### Slice 1: table and catalog
`supabase migration new stream_connections`, the rollback script and `supabase/tests/stream_connections.test.sql`. Then `models.ts`,
`repository.ts`, `supabaseRepository.ts`, `service.ts`, `instance.ts`, `cache.ts`, `controller.ts`, a fake in `src/test/`, the realtime table and the audit type.
`item_secrets.rs` and the two secret commands. Update `docs/DATA_MODEL.md`.
**Tests:** viewer, editor, other organization, project lock, version, audit without values (SQL); placeholders, references kept (P7), a
newer `v` stays read-only, conflict, an older realtime event is ignored (TypeScript).

### Slice 2: SSE engine
First the two refactors, each in its own commit with the old tests untouched: `sse.rs`, and `open` with `classify` in `http.rs`. Then
`stream/` without `path`, `project`, `llm` and `practice`, the other commands, and `src/lib/ipc/stream.ts`.
**Tests against a real local server:** comments, several `data` lines, `\r\n`, an event split over reads, invalid UTF-8, a message over the
limit, 45 s of silence with a paused clock, 401, HTML, 204, redirect, `retry` and `Last-Event-ID`, a proxy that does not answer,
an undefined variable in a header (nothing is sent), cancel in each state, scope change, the 11th connection, secrets masked in every output.

### Slice 3: section, setup and Raw
The first slice one can use, in development builds. Routes, nav entry, `StreamingHost`, home without practice cards, connection bar without the wave, setup sheet, Raw with search and filters,
problem view, save, conflict and viewer states, unsaved work. Exports from `requests`. Update `docs/PRD.md` §4 (WebSocket is listed as a non-goal) and add a
Streaming section, and add the module to `docs/ARCHITECTURE.md` §3.
**Watch:** the router drops params before the page has left the screen, so hold the last id as `CollectionOverviewScreen` does.
**Tests:** stores and services; a component test for each status in UX §5; axe on both screens.

### Slice 4: practice server
`practice/` with AI answer, notifications and live values, and the cards on the home page. It starts with the first practice connection.
**Tests:** port closed when idle, wrong token, wrong `Host`, a taken port, a second connection shares the server.

### Slice 5: Flow
`flow.ts` turns rows into exchanges, runs of chunks and silences. `FlowList` uses `useWindowedRows`; each row is a button whose name includes the times.
**Tests:** 118 chunks become one row, a gap over 4 s, a drop and resume, following and "12 new", 5,000 rows.

### Slice 6: AI answer and Fields
`path.rs`, `project.rs`, `llm.rs`, `answer.ts`, `AnswerPreview`, `FieldsSheet`, `ConnectedButtonGroup`. Read each provider's own docs when saving the sample streams: the formats change (PRD R5).
`path.rs` accepts `$`, `.name`, `["name"]` and `[0]` only. `pipeline/expression.rs` is not reused: its grammar starts with a step and forbids some names.
**Tests:** a saved sample for each format, reasoning, ended early, no usage, unknown format with a custom path, a path that finds nothing, HTML in the text.

### Slice 7: wave and rewind
`timeline.ts` cuts the rows at a moment; every preview and list takes the cut rows, so none knows about rewind. The wave is a canvas, a slider for assistive technology, and is drawn only while visible.
**Tests:** keys, `End` and `Esc`, messages that arrive while rewound, a moment older than the oldest kept row, reduced motion.

### Slice 8: notifications, live values, Open in Streaming
`notices.ts`, `values.ts` and their previews; charts are SVG, without a new package.
For ST-12: `send` reads a reply to its end, so an endless stream never becomes a response. `send_request` therefore also reports
"this is an event stream" as soon as the headers arrive. The waiting view and the finished response both offer "Open in Streaming"; a stream that ends still shows its full body, as today.
**Tests:** offered while waiting, after the end and after a timeout; the request itself is unchanged; pipelines behave as before.

### Slice 9: finish
Run `sse_load.mjs` against a release build for NFR-1 to NFR-3. Both themes at 1024 × 640, a keyboard pass, new colour pairs in `contrast.test.ts`, the new screens in `a11y-e2e.mjs`.
Remove the development gate (P15), write the `CHANGELOG.md` entry, and write down what was not checked.

**Before the release:** the migration must be on the hosted database first, with the owner's explicit yes. The app subscribes to all project tables on one
channel, so a missing table could stop live updates for collections and requests too. Try this on the local stack in slice 1.

## 9. WebSocket engine: contract for GraphQL slice 5

**Built on 2026-12-29**, before GraphQL slices 2 to 4 (owner), in `feat/streaming-websocket-engine`.
`crates/core/src/websocket.rs`, with no knowledge of GraphQL or Streaming. GraphQL needs little of this list, but a missing
item means changing the engine later under a released feature.

- [x] Uses the client from `http.rs`, so proxy, certificates and headers behave as for requests
- [x] A refused handshake returns the status, headers and body, not only an error (FR-60)
- [x] The caller gives subprotocols and learns which one was chosen (FR-50)
- [x] Text and binary messages in both directions, with a size limit for each connection
- [x] Close with a code and reason; the received code and reason are reported, and a loss without a close is told apart (FR-59)
- [x] Ping and pong are visible to the caller, with times (FR-54)
- [x] Can be dropped without a close, for failure tests (FR-92)
- [x] No reconnecting inside the engine, no limit on silence, cancel through a `CancellationToken`

**How it works.** The handshake goes through `http::open` and `Response::upgrade()`, then `tokio-tungstenite`
reads the socket. A refusal is an ordinary response. Differences from requests:

- Redirects are never followed, as in browsers.
- `ws://` with an `http://` proxy: `reqwest` cannot open a tunnel for plain HTTP, so the engine sends `CONNECT`
  itself (with `hyper`, already part of `reqwest`). With an `https://` proxy the handshake is forwarded, which some
  proxies do not pass on.
- **Not tested:** `wss://` against a real TLS server, through a proxy or not. Try it in slice 10.

## 10. Measurements

SP-1 ran on 2026-12-29: Windows 11, release build, 1,000 rows a second per connection, 10 KB per message, 5,000 kept.
Code on the branch `spike/streaming-speed`.

| Run | Data reaches the page (p95 / max) | Longest JavaScript pause | Memory rise |
| --- | --- | --- | --- |
| Pull, 16 ms | 35 / 42 ms | 20 ms | 50 to 110 MB |
| Push, 16 ms | 23 / 29 ms | 16 ms | 62 MB |
| Pull, 50 ms | 67 / 72 ms | 15 ms | 50 MB |
| Push, 50 ms | 57 / 67 ms | 17 ms | 44 MB |
| Pull, 100 ms | 116 / 118 ms | 17 ms | 53 MB |
| Pull, 16 ms, 60 s | – | no long task | 64 MB |
| Pull, three connections | 68 / 69 ms at 50 ms | 16 ms | 141 MB at 16 ms |

**Decision: tick and pull stays (P2), one tick each 50 ms.** Pushing is at most 12 ms faster, which does not pay for a
queue that grows when the UI is slow. 100 ms misses NFR-3. One full log is about 50 to 60 MB, far under NFR-2.

**Not measured: smoothness of painting.** Every run with traffic showed frame gaps up to about 500 ms, with no long
task and no late timer, and they changed when GPU painting was switched off. The PC had been idle for over 20 minutes,
probably with the screen off. Repeat the frame and paint-delay check by eye in slice 9, with the screen on (NFR-1).

**Memory limit for all logs (§14, question 3), recommendation:** 200 MB for all logs together, dropping the oldest
closed log first. Ten full logs would be about 550 MB. Not yet decided by the owner.

## 11. Traceability, release 1

| Requirement | Slice | | Requirement | Slice |
| --- | --- | --- | --- | --- |
| FR-1 to FR-7 | 1, 3 | | FR-23 | 3, 6 |
| FR-8 | 8 | | FR-30 to FR-32 | 2, 3 |
| FR-9 | 5 | | FR-33, FR-34 | 6 |
| FR-10 to FR-13 | 2, 3 | | FR-35, FR-36 | 8 |
| FR-14, FR-17 | 7 | | FR-37 | 2, 3 |
| FR-15 | 3, 5, 6, 7 | | FR-39 | 2, 3 |
| FR-20 to FR-22 | 6 | | FR-100, FR-101 (SSE) | 4 |

| Story | Slice | | Story | Slice |
| --- | --- | --- | --- | --- |
| ST-1 | 3 | | ST-8 | 2, 3 |
| ST-2 | 1, 3 | | ST-9 | 2, 3 |
| ST-3 | 2, 3 | | ST-10 | 7 |
| ST-4 | 3 | | ST-11 | 8 |
| ST-5 | 4 | | ST-12 | 8 |
| ST-6, ST-7 | 6 | | ST-30 | 5 |

FR-16, FR-38 and FR-40 are release 3.

## 12. Later releases

Structure only. Each needs its own plan section before it starts.

| Release | What is added | What stays the same | Decide first |
| --- | --- | --- | --- |
| **2** WebSocket, Socket.IO (planned in §15) | `ws_client.rs`, `socketio/` on `websocket.rs`; `TargetKind::WebSocket`; `stream_send`; participants as several sockets in one session (`participant` is in the row already); delivery matching in Rust; `ChatPreview`, `SendBar`; `practice/chat.rs` | Registry, log, rows, Flow, wave, Fields, table | SP-4 |
| **3** Checks, failure tests | `checks.rs`, evaluated in Rust as messages arrive; failure actions as session commands; export through a Rust save dialog, as in `mcp_save_resource` | Everything above | Which environments count as production: use `is_production` |
| **4** WebRTC data | `webrtc/`; signaling as rows; `PathPane` | Log, rows, Flow | SP-2. Decide too whether WebRTC becomes its own module |
| **5** Media | Call in the app on Windows and macOS, call page on Linux; macOS certificate | Signaling and steps from release 4 | PRD §10.1, SP-3 |

## 13. Risks

| Risk | Response |
| --- | --- |
| The gate is long and the code moves on | Check §3 again at the start; the contracts in §6 matter more than the file list |
| Shared `http.rs` and `sse.rs` change under released features | Separate commits, old tests untouched, MCP and request tests run first |
| 1,000 messages a second is too much for the webview | SP-1 before any UI; ticks let the UI skip ahead |
| `streaming` becomes the largest module | Subfolders now, a look at splitting off WebRTC before release 4 |
| Two looks for one control (P13) | Accepted by the owner. Decide after release 1 whether the app follows |
| Exported `requests` editors grow options for Streaming | Two at most: the secret column and the texts. If more is needed, move the editor to `src/components/` |

## 14. Open questions

| # | Question | Needed before | Answer |
| --- | --- | --- | --- |
| 1 | Is the order SSE, WebSocket, WebRTC right? (PRD Q1) | Slice 0 | Yes (owner, 2026-12-29) |
| 2 | Sync `{{variable}}` references in secret fields (P7)? | Slice 1 | Yes (owner, 2026-12-29) |
| 3 | A memory limit for all logs together? | Slice 2 | Decide with the numbers of SP-1 |
| 4 | Should a page of a stream that ended be kept when the project is switched? | Slice 2 | No, traffic belongs to its project |

## 15. Release 2: WebSocket and Socket.IO

_Status: accepted (owner, 2026-12-30). Slice 1 built; slices 2 to 10 not started._

Stories ST-13 to ST-18, ST-31 to ST-33 and SP-4; requirements FR-50 to FR-67; screens S7 to S9.

### 15.1 Decisions

| # | Decision | Why |
| --- | --- | --- |
| R1 | A session holds one to four sockets, one per participant. Each has its own task; all write to the one log, with `participant` on the row | One list keeps Flow, the wave and rewind as they are |
| R2 | Status is reported per participant. The UI derives the connection's mark | ST-16: one participant drops, the other stays live |
| R3 | A participant is a name and variable values that replace the environment's. The UI sends the merged values; Rust prepares each participant's request | `prepare` stays as it is |
| R4 | A typed participant secret stays on the device under `participant.<id>.<name>`; a `{{reference}}` is synced | Same rule as P7 |
| R5 | `request::prepare` accepts only `http` and `https`, so `ws` and `wss` are rewritten before it. The engine accepts both | No change to request behaviour |
| R6 | Text rows are masked with `Sanitizer::known`. Binary that is valid UTF-8 is masked the same way, then shown as hex | A server may echo a token in either |
| R7 | Delivery (FR-57) is matched in Rust, by the ID field of the message template, else by equal payload in order. A row carries who received it and after how long | The log sees every socket; the webview sees only extracts |
| R8 | `TargetKind` gains `WebSocket`; Socket.IO is a flag with its own options inside it (PRD D9) | Previews, participants and delivery are shared |
| R9 | No migration: the table already allows `websocket` and has `messages`. Settings stay `v: 1` under the new protocol | Older apps already show an unknown protocol as read-only |
| R10 | Reconnect is off by default and has no resume of its own. It waits 3 s, doubling to 30 s | BR-2; WebSocket has no `Last-Event-ID` |

### 15.2 Contracts

Added to §6. Exact fields are settled in the slice that uses them.

| Command | Does |
| --- | --- |
| `stream_send(id, session, participant, payload)` | Sends text or bytes. `payload` is `text` or `base64` |
| `stream_close(id, session, participant, code, reason)` | Closes one socket; waits 5 s for the answer, then drops it |
| `stream_drop(id, session, participant)` | Cuts one socket without a close frame |
| `stream_join(id, session, participant)` | Connects one participant again |

`stream_connect` and `stream_disconnect` act on all participants. `StreamEvent::Status` gains `participant`, `Tick`
reports `sent`, and `StreamRow` gains `participant`, `format` (`text`, `binary`) and `delivery`. `StreamRowKind` gains
`Open`, `Close`, `Ping` and `Pong`. New problem reasons: `Refused`, `Protocol`, `SocketIoServer`, `NamespaceRefused`,
`UnsupportedVersion`.

### 15.3 Slices

One branch for each, `feat/streaming-ws-<name>`, started from `streaming` and merged back into it. Each ends with the
checks in [agents.md](../../../agents.md#commands). WebSocket (1 to 7) is useful without Socket.IO (8 to 10).

| # | Slice | Stories | Main files | Tests |
| --- | --- | --- | --- | --- |
| 1 | Session for one socket | ST-13 (core) | `stream/ws_client.rs`, `stream/model.rs`, `registry.rs`, `log.rs`, `prepare.rs`, `commands/streaming.rs`, `lib/ipc/stream.ts` | `tests/stream_websocket.rs`: rows both ways, 403, loss, limits, masking, scope change |
| 2 | WebSocket tab: setup, send bar, Flow and Raw | ST-13, ST-18 (close) | `models.ts`, `routes.tsx`, `StreamingHomeScreen`, `SetupPanel`, `traffic/SendBar`, `flow.ts`, `problemText.ts`; remove the fixed `"sse"` routes | Component tests for each state, hex and Base64 send, axe |
| 3 | Saved messages, on connect, options, ping | ST-14, ST-18 | `service.ts`, `setup/`, `session.rs` | `{{variable}}` filled when sent, order after connect, ping times, missing pong |
| 4 | Practice chat server | FR-101 | `practice/chat.rs` | Same guards as the SSE practice server |
| 5 | Participants and lanes | ST-16 | `registry.rs`, `session.rs`, `flow.ts`, setup "Participants", secrets R4 | Two tokens, one drops, fifth refused |
| 6 | Chat preview and Live values | ST-15 | `project.rs` (chat item), `previews/ChatPreview`, `chat.ts`, `FieldsPanel` "Send as" | Own message once, typing for 5 s, HTML shown as text |
| 7 | Delivery between participants | ST-17 | `stream/delivery.rs`, `ChatPreview`, `flow.ts` | Received, late, not received in 5 s, offline |
| 8 | SP-4: library or own codec | SP-4 | spike branch, not merged | Against a Socket.IO 4 server: each item in BACKLOG §6 |
| 9 | Socket.IO engine | ST-31, ST-32 (core) | `stream/socketio/` | Fixtures of packets; a server in `tests/fixtures/` run with Node |
| 10 | Socket.IO setup, events, acks, recovery; finish | ST-31 to ST-33 | setup, `SendBar`, `flow.ts`, `problemText.ts` | ST-31 to ST-33 criteria, both themes, 1024 × 640, keyboard, speed run with four participants |

**Slice 1 as built** (2026-12-30, `feat/streaming-ws-session`):

- The session is `stream/ws_client.rs`. `StreamKind::WebSocket` carries the request, `reconnect` and `subprotocols`.
- `stream_send`, `stream_close` and `stream_drop` have no `participant` yet, and `stream_join` does not exist: all
  come with slice 5.
- `stream_disconnect` closes an open socket with 1000. Asking again while the server has not answered ends it at once.
- Ping and pong are answered but not recorded (slice 3). WebSocket rows have no preview item (slice 6).
- Binary rows are kept as hex; `size` is the number of bytes.

**Slice 2 as built** (2026-12-30, `feat/streaming-ws-section`):

- The section has `SSE` and `WebSocket` tabs; each returns to what was open under it. `ws://` and `wss://` addresses open
  under WebSocket from either home.
- A WebSocket has no preview yet: before connecting the setup is beside "Ready to connect", once live the traffic takes
  the width and "Set up" swaps it for the setup. The chat preview (slice 6) brings the two panes back.
- `traffic/SendBar` is one row that grows with the text, so the messages keep their room at 1024 × 640.
- `connection-bar/CloseMenu`: 1000, 1001, a chosen code with a reason, or drop.
- Subprotocols are saved as a list in `settings.subprotocols`.
- The wave draws a received mark over a sent one at the same moment, so an echo shows no orange.

**Slice 3 as built** (2026-12-30, `feat/streaming-ws-messages`):

- Saved messages are in the `messages` column (`id`, `name`, `format`, `text`, `onConnect`); no migration. They are
  shared with the project, and the Messages section says so.
- Rust fills `{{variables}}` in every text message, typed or saved, when it is sent, and masks the secret ones.
  `stream_send` takes the environment's values. Base64 and hex are sent as written.
- Messages for connecting are checked before anything opens, and are sent again after each reconnect, with the values
  of the moment Connect was pressed.
- `StreamKind::WebSocket` also carries `onConnect`, `ping` (`everyMs`, `message`) and `maxMessageBytes` (up to 16 MB).
- A ping lists a `Ping` and a `Pong` row. If the next ping is due and none was answered, `StreamStatus::Live` is sent
  again with `unresponsive`; the next pong clears it. A ping message is sent as text and tracks no reply.
- The close code is applied by the UI: Disconnect calls `stream_close` with it when it is not 1000. Leaving the
  project, signing out and closing the app still end the socket as before.

**Slice 4 as built** (2026-12-30, `feat/streaming-ws-practice`):

- `practice/chat.rs` has the two WebSocket examples, `practice:chat` and `practice:prices`, on the same server, port and
  token as the event streams. The guards are the same: loopback, `Host` and token. Messages are read up to 64 KB.
- Chat is one room for every practice connection. A message goes to everyone, the sender included, with the sender's
  `id` returned as `clientId`; `typing` goes to the others. Alone in the room, "Barista" answers. A `name` query
  parameter names the member.
- Live prices start after `{"type":"subscribe"}` and stop on `unsubscribe`, two a second.
- The WebSocket home has a card for each. They start with saved messages; Live prices sends its subscribe on connect.

**Slice 5 as built** (2026-12-30, `feat/streaming-ws-participants`):

- `StreamKind::WebSocket` carries `participants` (`name`, `variables`, `secretNames`), at most four; none is one socket.
  Instead of the UI sending merged values (R3), Rust lays them over the environment's, and resolves a value such as
  `{{saraToken}}` there, so a secret variable stays masked.
- Each socket masks the secrets of all participants, also those sent later.
- `StreamEvent::Status` and `StreamRow` carry `participant`; `stream_send`, `stream_close` and `stream_drop` take it.
  `stream_join` works while another participant is still connected; otherwise Connect starts over.
- Participants are saved in `settings.participants`. A variable named like a credential, or locked by hand, is a secret
  under `participant.<id>.<name>`.
- Disconnect and the close menu act on everyone; each participant has its own Disconnect and "connect again" in a bar
  above the traffic. "Send as" picks the sender. Flow has a lane for each and one for the server.
- The practice room names members after their participants.
- The speed run with four sockets (15.4) has not been repeated.

**Slice 6 as built** (2026-12-30, `feat/streaming-ws-chat`):

- A WebSocket with traffic has the two-pane layout of SSE: **Chat** or **Live values** on one side, the traffic on the
  other. The send bar stays for raw and saved messages.
- Rust reads each text message, sent or received, into `chat` or `typing` preview items. `StreamMapping` gained
  `sender`, `when` (`path = value`) and `send`, the template of what the chat sends.
- The default template is `{"type":"message","text":"{{text}}","id":"{{$id}}"}`; the UI fills it. A copy that comes back
  with the same `clientId`, `client_id`, `cid` or `id` is not shown again.
- One window for each participant, with its own field and Disconnect; they replace the participant bar while shown.
- A typing notice stays for 5 s, or until that person writes. The app does not send typing notices itself.
- Live values draws the numbers of one participant, since all receive the same ones.
- Delivery marks under own messages are slice 7.

**Slice 7 as built** (2026-12-30, `feat/streaming-ws-delivery`):

- Under an own message, each other participant: the time it took, "Waiting for", "Not received by" after 5 s (or once
  the session ends), or "was offline" when not connected as it went out. A later copy is marked "late".
- Worked out in the UI (`services/delivery.ts`) from the rows, by the ID the message carries. The planned
  `stream/delivery.rs` was not needed, and Flow shows no delivery marks.
- A server that never returns a sent ID, but did deliver something after the message, gets "Cannot tell if Sara got
  it: no ID came back" in place of "Not received".
- A message without an ID gets no marks.

**SP-4 result** (2026-12-30, Windows): **write our own codec** on `websocket.rs` and `reqwest`. Neither library is used.

Tried `rust_socketio` 0.6.0 (April 2024) and `tf-rust-socketio` 0.9.4 against a `socket.io` 4.8.4 server on this
computer, with the official JavaScript client as the control.

| Asked | `rust_socketio` | `tf-rust-socketio` |
| --- | --- | --- |
| Polling, then upgrade; WebSocket only | Works | Works |
| Namespace and auth | Works | Works |
| Our event with an acknowledgement | Works | Works |
| The server asks us for an acknowledgement | Cannot answer | Can answer |
| Events nobody listed | Shown | Shown, but not always in the order sent |
| Refused namespace | `connect()` succeeds; the refusal comes later as an error event | The same |
| Recovery (FR-67) | No: `pid` is not exposed, and a reconnect sends only the token | The same |
| Proxy | Polling only, from environment variables; the upgraded WebSocket went direct | The same |
| Packet as sent (FR-65) | Not exposed | Not exposed |

Both also bring `native-tls`, `reqwest` 0.12 and `tokio-tungstenite` 0.21 beside the app's own `rustls`, 0.13 and 0.30.
Recovery, the packet view, the app's proxy setting and ordered rows are each required, so a library would have to be
forked. Our own codec covers Engine.IO 4 and Socket.IO 5 packets, and reuses the proxy, TLS and limits the app has.

- Slice 9 needs no new Rust dependency. Its test server in `tests/fixtures/` needs `socket.io` from npm.
- Binary attachments can be shown as they arrive; reading and sending them stays in release 3 (FR-68).
- P9 stays: the SSE and WebSocket practice server is unchanged. No Socket.IO practice server is planned in §15.

**Slice 9 as built** (2026-12-30, `feat/streaming-socketio-engine`):

- `stream/socketio/`: `packet.rs` (codec), `transport.rs` (long-polling, upgrade, WebSocket), `session.rs`.
- `StreamKind::WebSocket` gained an optional `socketio` (`namespace`, `path`, `transport`, `auth`, `ackTimeoutMs`);
  `StreamPayload` gained `event` (name, JSON arguments, ack). The UI does not send either yet.
- Rows: a message's raw text is its packet (FR-65); previews and Fields read the arguments. New kinds `Ack` and
  `NoAck` (default 5 s) are rows of their own, tied to the event by its number. New problem reasons:
  `NamespaceRefused`, `UnsupportedVersion`.
- A refused namespace and a version 2 server end the session without retrying. A server that disconnects the client
  is not reconnected, as in the official client.
- Left for slice 10: recovery (FR-67), the "This is a Socket.IO server" offer on a plain WebSocket, answering the
  server's own requests for acknowledgement, and reading binary events back together.
- Tests run a real `socket.io` 4 server (`tests/fixtures/socketio_peer.mjs`), so Rust tests now need `npm ci`.
- Not tried: a proxy, TLS, and a failed upgrade.

**Slice 10 as built** (2026-12-30, `feat/streaming-socketio-ui`):

- Set up has a WebSocket / Socket.IO switch, with namespace, path, transport, acknowledgement wait, auth payload and
  saved events. An address with `/socket.io/` is read as Socket.IO.
- The send bar takes an event name, JSON arguments and "Ask for ack". Flow shows "ack N ms" or "no ack" on the
  event's row; its details show the answer.
- An auth payload with a written token, password or key stays on the device as a whole (`io.auth`).
- A plain WebSocket that fails against a Socket.IO server offers "Switch to Socket.IO". At address path `/` this asks
  `/socket.io/` once, without the connection's headers.
- Recovery (FR-67): kept for each participant across reconnect and join. Missed events are counted, and the server's
  offset is left out of lists and previews. "Ways to close" gained **Drop only <name>**, without which a participant
  could not be dropped while the session stayed. A single user cannot drop and rejoin; their recovery shows on an
  automatic reconnect.
- The chat preview reads an event's first argument, draws the newest 200 bubbles and shortens text over 1,000
  characters.
- Speed, four participants at 10,000 messages of 10 KB in 10 s (Windows, release Rust, development UI): frames 7 ms
  median, 62 ms p95; longest pause 264 ms (2.6 s before the two chat limits). **NFR-1 (100 ms, 60 s) is not shown
  met**; measure with a production UI before release.
- Not done: answering the server's requests for acknowledgement, joining binary attachments to their event (FR-68,
  release 3), a proxy, TLS, a screen reader, macOS and Linux.

### 15.4 Watch

- **Speed.** Four sockets write to one log. Repeat SP-1's run with four in slice 5.
- **Memory.** Release 2 makes the open question of §10 matter more: ten logs can hold about 550 MB.
- **Practice server.** It is written on `tokio::net` (P9). Socket.IO polling needs more; decide at SP-4.
- **GraphQL.** Slice 5 of GraphQL now only adds subscriptions on the built engine.
- **Module size.** `streaming` grows by about a third. Keep the `kebab-case` subfolders.


## 16. Release 3: checks and failure tests

_Status: proposed (2026-12-30), written when the owner asked to continue the releases._

Stories ST-19 to ST-22; requirements FR-16, FR-38, FR-40, FR-68, FR-90 to FR-94 and FR-102; screens S12 and S13.

### 16.1 Decisions

| # | Decision | Why |
| --- | --- | --- |
| C1 | Checks on messages are worked out in Rust, on the log, as rows arrive | Only the core has whole messages, and a result must not change when old rows are dropped |
| C2 | One command, `stream_check(id, session, checks)`, returns the results. Other definitions than last time replay the kept rows | No second copy of the definitions to keep in step |
| C3 | "Delivery within" is worked out in the UI, from `services/delivery.ts` | The matching by ID is there already (§15, slice 7) |
| C4 | A check is `passed`, `failed` or `waiting`, with one sentence of what was measured. A failure stays | A late success must not hide a failure |
| C5 | Checks are saved in the `checks` column; no migration. A kind the app does not know is kept and listed as not supported | Older builds must not delete newer checks |
| C6 | A new connection starts with checks that suit its protocol: SSE "first message within 2 s" and "no silence over 5 s", WebSocket "every message is JSON"; the AI answer practice also checks its end marker. A saved one with none keeps none | S12; no surprise failures on existing connections. The preview is often unknown until the first message |
| C7 | A script (FR-94) is the sent messages with their gaps, saved in `settings.script` | Shared with the project like saved messages |
| C8 | Failure tests ask first when the active environment is marked production (`isProduction`) | FR-93 |

### 16.2 Slices

One branch for each, `feat/streaming-checks-<name>`, started from `streaming` and merged back into it.

| # | Slice | Covers | Tests |
| --- | --- | --- | --- |
| 1 | Check engine: `stream/checks.rs`, types, command, wrapper | ST-19 (core), FR-90 | Each kind: passed, failed, waiting; replay; dropped rows |
| 2 | Checks tab: results, badge, add, edit, remove, defaults, save; delivery check; "Check this" on a message | ST-19, FR-91, S12 | Component tests for each state, viewer, axe |
| 3 | Test a failure: drop, invalid JSON, unknown event, burst, stop reading, ignore pings; production question | ST-20, FR-92, FR-93, S13 | Each action against a test server |
| 4 | Drop and resume for SSE with lost and repeated IDs; practice server misbehaves on request | ST-20, FR-38, FR-102 | Skipped and repeated IDs |
| 5 | Export a session as JSON Lines through a Rust save dialog | ST-22, FR-16 | Secrets masked; one line for each row |
| 6 | Run a session again | ST-21, FR-94 | Same messages, same gaps, checks run |
| 7 | Newline-delimited JSON streams; binary Socket.IO arguments | FR-40, FR-68 | Fixtures and the Node test server |
| 8 | Finish: both themes, 1024 × 640, keyboard, `a11y-e2e.mjs`, hand-off | | |

### 16.3 Acceptance criteria

**ST-19 Checks**

- Given the check "`$.type` is `ready` within 2 s", then it says Waiting until a match or 2 s pass, then Passed with the time or Failed.
- Given "Never silent for more than 3 s", when 4 s pass without a received message on a live connection, then it says Failed with the longest silence.
- Given "Every message is JSON" and one received message that is not, then it says Failed and names how many.
- Given "Closes with 1000" while connected, then it says Waiting.
- Given I am a viewer, then I can add checks for this session, and Save is missing.

**ST-20 Break the connection on purpose**

- Failure tests are offered only while live, and each says what it will do and what to look for.
- Given "Drop and resume" on a stream with event IDs, then it lists every lost or repeated ID, or says there are none.
- Given a production environment, then a test asks first.

**ST-21 Run again:** the same messages go out with the same gaps (each gap at most 10 s), and the checks start over.

**ST-22 Export:** the file has every kept row with its whole message, secrets are masked, and the app says that message contents are included.

**Slice 1 as built** (2026-12-30, `feat/streaming-checks-engine`):

- `stream/checks.rs` works out "first message", "silence", "match" and "every message is JSON". When messages came is
  counted from the start; what they said is read from the kept rows when the definitions change, so a changed or new
  check does not see dropped messages.
- Silence is counted from the start of the session, also before the first message.
- At most 20 checks.

**Slice 2 as built** (2026-12-30, `feat/streaming-checks-tab`):

- "Checks" is a third tab of the traffic pane, so checks can be added once a session exists. The results are asked for
  every 500 ms while the session is open.
- Delivery and close code are worked out in the UI (`services/checks.ts`).
- "Check this" on a received text message makes a "match" check from its `type`, `event` or first plain field.
- Tried in the running app (2026-12-30, Windows, local database): the AI answer practice and the chat practice,
  "Check this", a close code check, saving, light theme at 1024 × 640; an axe scan of the Checks view found no
  violations in either theme. Delivery with participants and the keyboard alone were not tried.

**Slice 3 as built** (2026-12-30, `feat/streaming-checks-failures`):

- "Test a failure" is one button with a menu at every width, below the preview, only while a WebSocket or Socket.IO
  session is live. SSE gets its tests with drop and resume (slice 4).
- One new command, `stream_fault(id, session, participant, fault)`: `stopReading` (10 s from the UI, at most 60 s) for
  both protocols and `ignorePings` for Socket.IO. A WebSocket's ping frames are answered by the library only while it
  reads, so "stop reading" also leaves them unanswered. The other tests use the send, drop and join commands.
- The burst is 50 messages sent one after another. Invalid JSON is for a WebSocket, "unknown event"
  (`api-caffeine:unknown`, with an acknowledgement asked for) for Socket.IO.
- With a second participant: Socket.IO "drop and recover" (away 3 s), WebSocket "drop". "Lose next" of the prototype
  needs the practice server and is left for slice 4.
- On an environment marked production every test asks first.
- Tried in the running app (2026-12-30, Windows): invalid JSON, burst and stop reading on the chat practice; unknown
  event, drop and recover and stop answering pings against the Socket.IO test server with two users. The production
  question is covered by a UI test only; light theme, 1024 × 640 and the keyboard alone were not tried.

**Slice 4 as built** (2026-12-30, `feat/streaming-checks-resume`):

- "Drop and resume" uses `stream_drop`. It resumes once even when reconnecting is off; if that attempt fails, the
  session is lost.
- The IDs are compared in the UI (`services/resume.ts`), in a line above "Test a failure". Lost events are named only
  when the IDs count up by one; otherwise it says they cannot be told. A gap or a repeat shows without a resume too.
- The practice server misbehaves through `stream_fault` (`practice`): go silent (8 s), skip an ID, close early, refuse
  the reconnect (503). Offered on the notifications and live values examples; the AI answer ends by itself. The server
  knows a stream by a `stream` query parameter.
- "Lose next" of the prototype (a WebSocket chat) is not built; FR-102 does not ask for it.
- Tried in the running app (2026-12-30, Windows) on the notifications example: drop and resume, skip an ID, go silent
  and refuse the reconnect behaved; close early ended the stream with reconnecting off.

**Slice 5 as built** (2026-12-30, `feat/streaming-checks-export`):

- "Export session…" is in the connection's "More" menu, also for a viewer, and is off until the session has a row.
- It first says that the file holds every kept message and that secrets are masked. `stream_export` then opens the
  system's save dialog and writes the file; the webview never sees a path.
- One JSON object per row: `sequence`, `atMs`, `direction`, `kind`, `format`, `participant`, `name`, `event`,
  `eventId`, `retryMs`, `size` and `data` (the message as it came, already masked; the sentence for a connection row).
  Rows the log has dropped are not in it.
- Tried in the running app (2026-12-30, Windows) on the notifications example: 39 rows written and parsed. A session
  with a secret was not exported in the app.

**Slice 6 as built** (2026-12-30, `feat/streaming-checks-replay`):

- Every message sent in a session is remembered as typed, with its participant and the gap before it (at most 10 s,
  at most 200 messages). Messages sent on connect are not in it: connecting sends them again.
- In the "More" menu of a WebSocket or Socket.IO connection: "Run session again", "Keep as script" (asks first), and
  with a kept script "Run script" and "Remove script". The script is in `settings.script`; no migration.
- A run connects anew, so the checks start over, waits for its participants to be live, and stops on Disconnect.
  Variables take the values of the active environment at the time of the run.
- Messages sent by the failure tests are part of the session too. A run does not ask on a production environment.
- Tried in the running app (2026-12-30, Windows) on the chat practice: two messages ran again with their gaps, and
  "Keep as script" added "Run script (2)". Saving, running the kept script and Socket.IO were not tried in the app.

**Slice 7 as built** (2026-12-30, `feat/streaming-checks-formats`):

- A reply with the content type `application/x-ndjson`, `application/ndjson`, `application/jsonl`,
  `application/x-jsonlines` or `application/stream+json` is read one line a message, as `message` events. Blank lines
  are skipped; a last line without a newline still counts. Such a stream has no IDs, so reconnecting starts over.
- A Socket.IO argument written `{"$binary":"<Base64>"}` is sent as a binary attachment. A received binary event is
  put back together and shows its bytes in the same form; secrets written in the bytes are masked first. An event with
  more than 32 attachments is listed as it arrived, each frame by itself.
- Fixtures: a line-stream case in `stream_sse.rs`, an `upload` event in the Socket.IO peer (WebSocket and polling).
- Tried in the running app (2026-12-30, Windows): a local NDJSON server (5 lines) and the Socket.IO peer (one binary
  argument there and back).

**Slice 8 as built** (2026-12-30, `feat/streaming-checks-finish`), on Windows in the development build:

- `a11y-e2e.mjs` now also scans Checks, the "Test a failure" and "More" menus and the export question, in both
  themes. One finding, `aria-hidden-focus` on the two open menus; the top bar's "More options" menu reports the same,
  so it comes with how every menu of the app is built.
- 1024 × 640, both themes: chat, Checks, both menus and the notifications stream; nothing cut off.
- Keyboard: Tab order, both menus with arrows and Esc, the export question (starts on Cancel), focus back where it
  was, the Checks tab and its controls.
- Not checked: the menu items of a live session with sent messages by keyboard, a screen reader, a release build
  under load with checks on, macOS and Linux.

## 17. Release 4: WebRTC data channels

Built 2026-12-31 from the user's request to implement the next release. Stories ST-23 to ST-26; FR-70, FR-73 to FR-79.

### 17.1 Decisions

| ID | Decision | Why |
| --- | --- | --- |
| W1 | SP-2: the `webrtc` crate 0.21.5 in the Rust core, not the webview | WebKitGTK has no WebRTC and data channels must work on Linux (NFR-8). `str0m` leaves STUN and TURN to the caller, and FR-73 needs TURN |
| W2 | Part of the `streaming` module, not its own module | It shares the catalog, sessions, traffic and checks (plan P1) |
| W3 | No migration: `protocol = 'webrtc'` was already allowed; options are `settings.webrtc` | settingsVersion stays 1 |
| W4 | TURN passwords are device secrets under `ice.<id>.credential` | BR-5 |
| W5 | A channel travels in a row's `participant` field | No new field in traffic rows |
| W6 | `turns:` and `stuns:` are refused with a clear message | The library's support was not tried |
| W7 | A proxy in Settings makes Connect ask first | BR-4 |

SP-2 results (Windows): echo over a data channel in 4 ms on one computer, and relay-only through a local TURN server. A standalone release binary of the spike was 3.8 MB, an upper bound for what the app grows by; the app's own growth was not measured.

### 17.2 Slices as built

1. Engine: `stream/peer/` (session, signaling, practice echo peer, statistics), command `stream_describe`, event `peer`. Seven tests in `tests/stream_webrtc.rs`, with a real TURN server in-process.
2. Screens: the WebRTC tab, setup (signaling, servers, relay only, channels), the four steps, copy and paste, Messages and Shared pad previews, and the Path tab (steps, ways, channels, offer and answer, round trip and data rate).

### 17.3 Differences from the specification

- Flow has two lanes, You and Peer. Signaling shows as rows between them, not as a third lane.
- Lost positions on the shared pad are known only for points this side sent and got back, or simulated as lost. With another application on the other side, its loss shows only as gaps in what arrives.
- Offer and answer are compared by a one-line summary each, not side by side text.

### 17.4 Checked

Windows, 2026-12-31: typecheck, lint (warnings only), UI tests (649 passed, 14 skipped, before a last small change; streaming tests rerun after), build, Rust format, clippy and tests (489). In a development copy with the local database: the echo peer, a message, the shared pad with 30% loss, the Path tab, making an offer and pasting something wrong, "Relay only" without a TURN server, dark theme, light theme at 1024 × 640.

Not checked: macOS, Linux, a screen reader, keyboard-only use, `a11y-e2e.mjs` with these screens, a browser or another computer as the peer, a public STUN or real TURN server, TURN over TCP, HTTP signaling in the app (covered by Rust tests), a proxy, saving a connection and reopening it in the app (covered by unit tests).

## 18. Release 5: calls

Planned 2026-12-31. Stories ST-27 to ST-29; FR-71, FR-72, FR-80 to FR-86. Screens S14 and S15.

Before planning, PRD §10.1 was read again and its Linux facts checked (2026-12-31): WebKitGTK 2.56 is not out (planned for about March 2027) and the Tauri CEF runtime is still alpha. D10 stands.

### 18.1 Decisions

| ID | Decision | Status |
| --- | --- | --- |
| K1 | A call is a connection of its own, made by the webview (`RTCPeerConnection`), beside the Rust data-channel connection | proposed |
| K2 | The call code has no Tauri or React imports below `services/call/`, so the Linux call page can use it too | proposed |
| K3 | The practice peer of a call is a second connection in the same page, which returns what it gets. No Rust media code | proposed |
| K4 | Pictures and tracks are swapped with `replaceTrack`, so a change of source never renegotiates | proposed |
| K5 | "Stop camera" ends the camera track, so that the camera light goes off; "Mute" only silences the track | proposed |
| K6 | With a real peer, the call's offer and answer go the same way as the connection's (copy and paste, or HTTP through Rust). TURN passwords are then handed from the Rust secret store to the webview for that call only | built, slice 3 |

### 18.2 Slices

1. Test picture and tone against the practice peer, with round trip, loss, jitter and rates (FR-80).
2. Own camera and microphone: check, send, mute, stop, change device, what is wrong and what to do (FR-81 to FR-84).
3. A real peer: copy and paste, and HTTP (K6).
4. Camera and sound settings (FR-85).
5. Signaling over WebSocket (FR-71), WHIP and WHEP (FR-72).
6. Linux: the call page on `127.0.0.1` (FR-86, BR-9).
7. Finish: macOS `Info.plist` and signing (D11), SP-3 on macOS and Linux, accessibility, themes, 1024 × 640.

SP-3 needs a Mac and a Linux computer. Neither has been tried.

### 18.3 Slices 1 and 2 as built

Built 2026-12-31: `services/call/`, `hooks/useCall.ts`, `components/call/` and a "Call" preview beside Messages and Shared pad.

Differences from S14:

- No step 1 text with three promises, no microphone level meter, no speaker test sound.
- Mute and Stop camera are not split buttons; the devices are two lists below them.
- No "Open system settings" or "Use the test picture" action beside a problem.
- Rewind does not show the call numbers of that moment.
- "Camera or mic on" in the connection bar does not lead to the call on click.
- The practice peer only.

Checked on Windows, in a development copy, with WebView2's **fake** camera and microphone: the test call both ways with its numbers; turning on, sending, mute, stop camera; tracks ended and the sign gone after leaving the section; an axe scan with no violations; dark, and light at 1024 × 640. WebView2 shows its own permission prompt, so no Tauri permission handler is needed for Windows; the prompt's answer was skipped with a flag.

**Open:** the fake camera's track often ends about a second after it is drawn in a `<video>` element. It did so without any app code too, so it is put down to the fake device. It has not been tried with a real camera. At 1024 × 640, sending with a problem message shown needs a little scrolling.

Not checked: a real camera or microphone, the permission prompt's "Block", unplugging, keyboard-only use, a screen reader, macOS, Linux.

### 18.4 Slice 3 as built

Built 2026-12-31. Commands `stream_call_servers` and `stream_call_offer`; `services/call/link.ts` `openPeerLink`; `services/callTarget.ts`. The copy-and-paste form is shared with the connection (`components/peer/DescriptionExchange.tsx`).

- The call follows the connection's role: it offers or answers as the connection does, and needs the connection live first. A peer with media but no data channel cannot be called.
- The offer and answer carry all addresses (no trickle), as for data channels.
- With copy and paste, the call's answering side waits as long as the other side takes; "Cancel call" ends it.

Checked on Windows: typecheck, build, UI tests (662 passed, 14 skipped, 1 failed: the GraphQL editor test that times out in full runs and passes alone), Rust format, clippy and tests (492, built with `-j 2`). In a development copy, against a second browser on the same computer: the connection and the call over HTTP, and by copy and paste in both roles, with picture and sound both ways; a wrong paste is refused; the fake camera sent to that peer.

Not checked: another computer, STUN or TURN with a call, "Relay only", a proxy, a refused offer in the app (Rust and unit tests), a media server, macOS, Linux.

### 18.5 Slice 4 as built

Built 2026-12-31. A "Camera and sound" section in the WebRTC setup (`components/peer/CallSetup.tsx`): picture size, pictures a second, video codec, direction, the clock in the test picture, echo removal, noise reduction and volume levelling (FR-85).

- The settings are saved with the connection, in its `webrtc` settings (`call`); no migration. They apply from the next call, so changing them never asks to reconnect.
- The last camera and microphone are remembered in the webview's local storage of this computer, not saved to the server.
- A codec this computer lacks is ignored. The numbers show the codec in use.
- "Receive only" never asks for the camera; "Send only" says nothing comes back.

Checked on Windows in a development copy with a fake camera: 1280 × 720 and VP9 in use, send only, receive only, and the settings after a reload. Not checked: a real camera with these settings, other frame rates and codecs by eye, the sound switches, a real peer with a direction other than both, macOS, Linux.

### 18.6 Slice 5 as built

Built 2026-12-31: three more ways of signaling under Set up (FR-71, FR-72).

- **WebSocket** (`stream/peer/websocket_signaling.rs`): the app offers. It sends `{"type":"offer","sdp":…}`, with the SDP at the chosen field, and takes the first answer at the answer field. Candidates that arrive before it, or within a second of quiet after it, are added; later ones are not. An echo of the offer is ignored. Works for data channels and for a call. The app cannot answer an offer that arrives over a WebSocket.
- **WHIP and WHEP**: media only, so there is no Connect; the call starts from the preview (`components/peer/MediaCall.tsx`). WHIP sends only, WHEP receives only. Ending the call sends DELETE to the `Location` of the reply, and only when it is on the same server as the address, because the request carries the token. WHEP is labelled a draft.
- The signaling runs in Rust (`stream_call_offer`, new `stream_call_close`), so auth, headers, variables and the proxy apply.
- A send-only call now shows the rates of what is sent.

Not built: ICE servers from the `Link` header, trickle or restart with PATCH, and a DELETE when the app is closed during a call. Leaving a media call ends it without asking.

Checked on Windows in a development copy against a test peer in a browser on the same computer: WebSocket with data channels and a call; WHIP with picture and sound arriving; WHEP playing; DELETE after both. Token on DELETE and a foreign `Location`: Rust test. Not checked: a real media server (ST-28 asks for one open-source server), a real signaling server, a proxy, macOS, Linux.

### 18.7 Slice 6 as built

Built 2026-12-31 (FR-86, BR-9, S15), **not tried on Linux**.

- **When:** a webview with no `RTCPeerConnection` on Linux, or a build with `VITE_CALL_PAGE=1` (to try it elsewhere). Windows and macOS keep the call in the app.
- **Server** (`stream/call_page.rs`): loopback, random port, one page at a time. The link works once and sets an `HttpOnly`, `SameSite=Strict` cookie, so the address holds no token. `Host` is checked on every request and `Origin` on every POST. It serves `call.html` and its `/assets/` from the app's own build.
- **Page:** `call.html`, a second entry of the build (`screens/CallPage.tsx`), with the same `Call` and `CallView` as the app. Signaling goes through the server to Rust, so auth, variables and the proxy apply. It receives the TURN passwords of this call only.
- **App** (`components/call/BrowserCallView.tsx`, `hooks/useCallPage.ts`): open, copy link, state, numbers, mute, stop camera, end. A closed tab is noticed within about ten seconds.

Differences from S15: the page has no "Use the test picture" action beside a refused permission; a reloaded tab shows in the app as an ended call, not a closed page; no "Test a failure" entries.

Checked on Windows with `VITE_CALL_PAGE=1`, the page in a Chromium browser on the same computer: the practice peer and WHIP with the test picture, numbers in both windows, End call from the app, a closed tab, a used link, a request with no cookie; host and origin checks in a Rust test. Not checked: Linux (Firefox or Chromium), camera and microphone in the page, mute and stop camera from the app, HTTP, WebSocket and copy-and-paste signaling from the page, a release build's assets, the app closing while the page is open.

### 18.8 Slice 7: what was done on Windows

2026-12-31. The macOS and Linux trials (SP-3) are **still open**.

- `src-tauri/Info.plist` with the camera and microphone reasons, and `Entitlements.plist` with the two device entitlements of the hardened runtime.
- The release workflow imports our own certificate when the `MACOS_CERTIFICATE` (base64 of a `.p12`) and `MACOS_CERTIFICATE_PASSWORD` secrets exist, and signs with it. Without them it only warns. **Never run**: it needs the secrets and a macOS runner.
- Call preview and setup in the running app at 1024 × 640, dark and light: no axe (WCAG 2.2 AA) violations, nothing overflowing, the call controls take keyboard focus. Not checked: the browser call page, a screen reader, the copy and paste exchange at this size.

To make the certificate (once; keep the files and password backed up and out of the repository, a new certificate makes users allow the camera again):

```sh
openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -keyout key.pem -out cert.pem \
  -subj "/CN=API Caffeine Signing" -addext "keyUsage=critical,digitalSignature" \
  -addext "extendedKeyUsage=critical,codeSigning"
openssl pkcs12 -export -legacy -inkey key.pem -in cert.pem -out signing.p12
base64 -w0 signing.p12   # the value of MACOS_CERTIFICATE
```

Try the step with a `tauri-v*` test tag first: it builds the installers without publishing a release.

## 19. Release 6: LLM

Built on `feat/streaming-llm`. Decisions:

| # | Decision | Why |
| --- | --- | --- |
| L1 | `llm` is a fourth protocol in `stream_connections`; `settings.llm` holds what is not the request | Reuses saving, roles, realtime and device secrets |
| L2 | Its own screen (`LlmScreen`) | No Connect button; each question is one request |
| L3 | Each question is one session under the connection's id | Reuses SSE reading, masking, proxy, limits and Stop |
| L4 | Rust builds the body and reads the answer; TypeScript builds only the address (`services/llm/endpoint.ts`) | The formats are tested against a local server |
| L5 | Answer text comes as `StreamEvent::Answer`, not from log rows | The log keeps 5,000 rows |
| L6 | `{{variables}}` work in URL, key, headers and model, **not** in messages or instructions | Prompts often contain `{{ }}` |
| L7 | No redirects are followed | `x-api-key` and the like would go to the other host |
| L8 | A stored key is tied to its origin (BR-10) | A shared connection could be pointed at another server |
| L9 | Models are asked for only after the user acts | Nothing connects by itself |
| L10 | OpenAI Responses is sent `store: false` | The conversation stays off their servers |
| L11 | "Extra fields" merges into the body; `null` removes; `stream`, `model` and messages are protected | Covers server differences |
| L12 | Provider logos are bundled in `src/assets/providers`, with the initial as fallback | Owner's request; their brand rules are to be checked before release |

Code: `crates/core/src/stream/llm/` (bodies, reader, model list, errors), `stream/chats.rs` (files under
`llm_chats/kept|unsaved/<user>/<project>/<connection>/<chat>/`), `services/llm/`, `store/chats.ts`, `components/llm/`.
The formats were checked against the providers' documentation on 2026-12-31 and tested against local servers and the
practice model only, **not against real providers**. Unconfirmed: Mistral's address, xAI's Chat Completions path,
Gemini's `inlineData` spelling, and whether `anthropic-version: 2023-06-01` accepts adaptive thinking.
