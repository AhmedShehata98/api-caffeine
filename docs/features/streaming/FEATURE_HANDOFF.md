# Feature Handoff: Streaming

- Feature ID: not assigned
- Stage: implementation
- State: releases 1 (SSE), 2 (WebSocket and Socket.IO), 3 (checks and failure tests) and 4 (WebRTC data channels) are built; release 5 (calls) has slices 1 to 6 of 7 (the Linux call page, not yet tried on Linux; test picture, own camera and microphone, a real peer by copy and paste, HTTP or WebSocket, camera and sound settings, WHIP and WHEP); all on the `streaming` branch; released in 3.3.0 (2026-12-31); the owner chose to release it before release 5 was finished, and the hosted database has both migrations
- Branches: `streaming` is the master branch of this feature. Start `feat/streaming-*` branches from it and merge them back into it. `streaming` goes into `main` only when the feature is stable and ready for production.
- Updated: 2026-12-31
- Next responsible role: the owner has tried a call with a real camera (2026-12-31, works); the owner tries WHIP or WHEP against a real media server; then the call page on a Linux computer (plan §18.7) and slice 7
- Pushed: `origin/streaming` was brought up to date on 2026-12-31; push again only when the owner asks

## Objective and scope

- Objective: connect to, test and debug SSE, WebSocket, Socket.IO and WebRTC servers, with a preview close to real use beside the traffic.
- In scope: own nav rail section with three sub-sections, previews, flow and raw traffic, rewind, checks, failure tests, practice server.
- Out of scope: [PRD.md](PRD.md) §5 and §9.

## Documents

- Vision, competitors, requirements, risks: [PRD.md](PRD.md)
- Order, releases, stories: [BACKLOG.md](BACKLOG.md)
- Screens, states, wording: [UI_UX_SPEC.md](UI_UX_SPEC.md)
- How it is built: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
- Clickable prototype: [prototype/index.html](prototype/index.html). One generated file; the script that made it is not kept, and the app does not use it.

## Decisions and constraints

| Decision | Status | Source / rationale |
| --- | --- | --- |
| Separate "Streaming" section with a sub-section per protocol | confirmed | user request, 2026-12-29 |
| A preview close to real use per protocol, such as chat for WebSocket | confirmed | user request, 2026-12-29 |
| Settings and UX details are the designer's choice | confirmed | user request, 2026-12-29 |
| Socket.IO is in the first WebSocket release | confirmed | user reply, 2026-12-29 |
| The first design must become clearly better, based on Google's official Material 3 guidance | confirmed | user reply, 2026-12-29 |
| The second UI/UX design is approved ("UI/UX are now perfect") | confirmed | user reply, 2026-12-29 |
| Real camera and microphone are a must in the call release, and their screen is designed | confirmed | user reply, 2026-12-29 |
| Calls run in the app on Windows and macOS, and in the user's browser on Linux. **Important: look at this again later** | confirmed | user reply, 2026-12-29; when to look again: PRD §10.1, ST-34 |
| macOS releases are signed with our own fixed certificate (free). **Important: look at this again later** | confirmed | user reply, 2026-12-29; PRD D11, §10.1 |
| No early test of the Linux call page and the macOS certificate; SP-3 tries them before release 5 | confirmed | user reply, 2026-12-29; risk accepted |
| Camera and microphone turn off when the user leaves the call | proposed | PRD BR-8 |
| Socket.IO is a kind of WebSocket connection, not a fourth sub-section | proposed | PRD D9 |
| Connected button groups, secondary container for selection, separate rounded panes: in Streaming only | confirmed | user reply, 2026-12-29; UI_UX_SPEC.md §2 |
| Order SSE, WebSocket, WebRTC | proposed | PRD Q1 |
| WebRTC engine for data channels: the `webrtc` Rust crate | decided | spike SP-2, plan §17 (W1) |
| Streaming SSE (release 1) goes now; release 2 (WebSocket) still waits for the engine from GraphQL slice 5 | confirmed | user answer, 2026-12-29; replaces "after GraphQL slices 2 to 5"; PRD Q3 |
| This round builds slices 0 to 3: speed spike, table and catalog, SSE engine, section with setup and Raw | confirmed | user answer, 2026-12-29 |
| The prototype test with three to five developers is skipped; the risk is accepted | confirmed | user answer, 2026-12-29 |
| A `{{variable}}` reference in a secret field is synced; a typed value stays on the device (plan P7) | confirmed | user answer, 2026-12-29 |
| Socket.IO library or own codec | pending | PRD R7, spike SP-4 |
| Socket.IO version 2 servers are not supported | proposed | PRD Q5 |
| No automatic reconnect by default | proposed | matches GraphQL FR-24 |
| The WebSocket engine is built now, before GraphQL slices 2 to 4, and release 2 follows | confirmed | user answer, 2026-12-29; replaces the order in the row on release 1 |
| Release 2 plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) §15 | confirmed | user reply, 2026-12-30 |
| Release 3 follows release 2; GraphQL slices 2 to 5 wait | confirmed | user request "continue releases", 2026-12-30 |
| Release 3 decisions C1 to C8 and slices: plan §16 | proposed | written 2026-12-30 |

| A fourth sub-section, LLM; chats on the device; Bedrock's SSE endpoint only; Markdown; text and images | confirmed | user answers, 2026-12-31; PRD D12 |
| Providers show their real logos, the initial as fallback | confirmed | user request, 2026-12-31; replaces "no logos" |

## Technical context

- An SSE reader exists in `src-tauri/crates/core/src/mcp/sse.rs`. It belongs to the MCP module and does not report comments, which FR-31 needs.
- `build_client` in `http.rs` uses the request timeout as the longest silence while reading. FR-32 needs its own value.
- The one WebSocket engine is `crates/core/src/websocket.rs`, tested in `tests/websocket.rs`; how it behaves: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) §9. The WebSocket session (`stream/ws_client.rs`) is its first caller; no screen uses it yet.
- `mcp_servers` is the model for the new table: secret keys, roles, versions, live updates.
- New unsaved work must be added to `src/app-shell/unsavedWork.ts`.
- `docs/PRD.md` §4 lists WebSocket as a non-goal. Update it with the first code change, as was done for GraphQL.

## Progress and verification

- Completed: research from public docs, PRD, backlog, UX specification, prototype (second design), implementation plan (draft).
- Checked: see [UI_UX_SPEC.md](UI_UX_SPEC.md) §8.
- Built (2026-12-29): speed spike, table and catalog, SSE engine, section with setup and Raw, on `feat/streaming-catalog`, `-engine`, `-section`, `-raw`.
- Built (2026-12-29, `feat/streaming-practice`): practice server, Flow, previews (AI answer, notifications, live values) and Fields, wave and rewind, "Open in Streaming".
- Checked for slices 4 to 8: Rust format, clippy and workspace tests; typecheck, lint and UI tests. The GraphQL editor test in `requests.test.tsx` times out in some full runs and passes alone.
- Slice 9 (2026-12-29, Windows, local database): slices 4 to 8 tried in the real app; both themes, 1024 × 640 and 900 px; keyboard order and focus rings; `a11y-e2e.mjs`, now with the Streaming screens, no violations. Fixed what turned up: rows lost at the end of a stream, "Ended early" shown while rewound, slow notification cards, a Flow row name. `sse_load.mjs` on a release build: 60,000 messages of 10 KB at 1,000 a second, no long task, timer at most 62 ms late, memory up 210 MB (NFR-1, NFR-2). A development build does not meet them (freezes up to 444 ms). No `CHANGELOG.md` entry while the development gate (P15) hides the section. Not done: colour pairs in `contrast.test.ts` (axe covered text only), NFR-3 timestamps.
- Restyle (2026-12-30, `feat/streaming-ui-match`, since merged into `streaming`): the SSE, WebSocket and Socket.IO screens now follow the prototype; Flow draws one row for a message and its copies. Differences: [UI_UX_SPEC.md](UI_UX_SPEC.md) §10.
- Differs from the spec or plan: the wave is SVG, not canvas; no new-question field under the AI answer; Flow rows have no "Save" or "Send again"; OpenAI Responses event names were not checked against the docs.
- WebSocket engine (2026-12-29, Windows): `cargo fmt --check`, clippy with warnings as errors and the workspace tests pass, 17 of them for the engine. Not tested: `wss://` with a real certificate. New crates: `tokio-tungstenite`, `futures-util`, and `hyper`, `hyper-util`, `http-body-util` for the proxy tunnel.
- Release 2 slice 1 (2026-12-30, Windows): Rust format, clippy and workspace tests, typecheck and UI tests pass; session tests in `tests/stream_websocket.rs`. Not tried in the running app: there is no screen yet. The race between a disconnect and a lost connection is handled but has no test.
- Release 2 slice 2 (2026-12-30, Windows, local database): typecheck, UI tests and build pass. Tried in the running app
  against a small echo server: subprotocol, text and hex both ways, `Ctrl+Enter`, close with a code, drop, a refused
  handshake, save; 1024 × 640 and both themes. `a11y-e2e.mjs`, now with the WebSocket screens, no violations. Not
  tried: `wss://`, keyboard only, reconnect.
- Release 2 slice 3 (2026-12-30, Windows, local database): Rust format, clippy and tests, typecheck, UI tests and build
  pass. Tried in the running app: a message sent on connect, ping and pong, a saved message sent from the menu and one
  saved from the traffic, all kept after a reload; `a11y-e2e.mjs` no violations. Not tried in the app: a server that
  stops answering pings (covered by a Rust test), a custom close code and the size limit (tests), `wss://`.
- Release 2 slice 4 (2026-12-30, Windows): Rust format, clippy and tests, typecheck, UI tests and build pass. Tried
  in the running app: both cards connect in one click, the room answers a saved message, prices arrive after the
  subscribe; `a11y-e2e.mjs` no violations. Two members in one room is covered by a Rust test only.
- Release 2 slice 5 (2026-12-30, Windows): Rust format, clippy and tests, typecheck, UI tests and build pass. Tried
  in the running app: two participants in the practice room, lanes, one disconnects and connects again, 1024 x 640;
  `a11y-e2e.mjs` no violations. Participant tokens and the four limit are covered by tests only.
- Release 2 slice 6 (2026-12-30, Windows): Rust format, clippy and tests, typecheck, UI tests and build pass. Tried in
  the running app: two chat windows in the practice room, live prices as values, 1024 x 640; `a11y-e2e.mjs` no
  violations. Typing, custom templates and Fields are covered by tests only; light theme not looked at.
- Release 2 slice 7 (2026-12-30, Windows): typecheck, UI tests and build pass. Tried in the running app: delivery times
  and "was offline" in the practice room; `a11y-e2e.mjs` no violations. "Waiting", "Not received" and a server without
  IDs are covered by tests only.
- Release 3 slices 1 and 2 (2026-12-30, Windows): check engine and Checks tab. Rust format, clippy and tests, typecheck,
  lint, UI tests (629 passed, 14 skipped) and build pass. What was tried in the app: plan §16.
- Release 3 slice 3 (2026-12-30, Windows): failure tests for WebSocket and Socket.IO. Rust format, clippy and tests,
  typecheck, lint, streaming UI tests (81 passed, then one more for the production question, 24/24 in the app file)
  and build pass. What was tried in the app: plan §16.
- Release 3 slice 4 (2026-12-30, Windows): drop and resume for SSE with lost and repeated IDs, and the practice server
  misbehaving on request. Rust format, clippy and tests, typecheck, lint, UI tests (637 passed, 14 skipped) and build
  pass. What was tried in the app: plan §16.
- Release 3 slice 5 (2026-12-30, Windows): export a session as JSON Lines. Rust format, clippy and tests, typecheck,
  lint, UI tests (638 passed, 14 skipped) and build pass. What was tried in the app: plan §16.
- Release 3 slice 6 (2026-12-30, Windows): run a session again, and keep it as a script. Typecheck, lint, UI tests
  (642 passed, 14 skipped) and build pass; Rust was not changed. What was tried in the app: plan §16.
- Release 3 slice 7 (2026-12-30, Windows): newline-delimited JSON streams and binary Socket.IO arguments. Rust
  format, clippy and tests, typecheck, lint, UI tests (642 passed, 14 skipped) and build pass. Tried in the app: plan §16.
- Release 3 slice 8 (2026-12-30, Windows): accessibility, 1024 × 640, both themes and keyboard. Results and what was
  not checked: plan §16.
- Release 4 (2026-12-31, Windows): what was built and checked: plan §17.
- Release 5 slices 1 and 2 (2026-12-31, Windows): what was built, checked and left open: plan §18.3. The Linux facts in PRD §10.1
  were checked again the same day and D10 stands.
- Release 5 slice 3 (2026-12-31, Windows): a real peer. What was checked and left open: plan §18.4.
- Release 5 slice 4 (2026-12-31, Windows): camera and sound settings. What was checked and left open: plan §18.5.
- Release 5 slice 5 (2026-12-31, Windows): WebSocket signaling, WHIP and WHEP. What was checked and left open: plan §18.6.
- Release 5 slice 6 (2026-12-31, Windows only): the browser call page for Linux. What was checked and left open: plan §18.7.
- Not done: user interviews, test with developers. Not checked: macOS, Linux, a screen reader, painting smoothness under load. The hosted database does not have the migration.
- LLM, release 6 (2026-12-31, `feat/streaming-llm`): built as plan §19. Migration applied to the local database with `supabase migration up`; **no hosted `db push`**. Tried in the real app with the practice model: dark and light at 1440 × 900; refusal, early end, Stop, saving and reopening at 1024 × 640; all checks pass. A development build is slow while an answer streams (about 130 ms per update, React development mode); a production frontend build has no long tasks. Merged into `streaming`, not pushed. Not tested: any real provider, images in the real app, reduced motion, keyboard only, a 100 KB answer, a screen reader. The owner types their own keys for the real-provider test (OpenAI both APIs, Anthropic, Gemini, Bedrock: model list, answer, reasoning, image). Before release: check the logo brand rules, and Mistral's and xAI's addresses.

## Risks and blockers

- **Come back to it:** calls in the browser on Linux are a way around, not the goal. Look again at WebKitGTK 2.56 (planned for spring 2027) and before planning release 5. Full list: PRD §10.1.
- Linux: no WebRTC in the webview until WebKitGTK 2.56 (PRD R1). macOS: no fixed signing identity, so permission is lost with each update (PRD R8). The way around is decided in PRD §10.1; macOS gets a free fixed certificate (PRD D11). Nothing was run on either system.
- No current Rust library for Socket.IO (PRD R7).
- Socket.IO makes release 2 larger.
- The value of previews is a hypothesis until developers try the prototype (PRD §11).

## Next steps

1. Release 5 slice 7 is done as far as Windows allows (plan §18.8). Open: the owner creates the macOS certificate and its two secrets; try the call page on Linux (§18.7) and calls, permissions and signing on a Mac.
2. The owner reads plan §16.1 and tries Checks and "Test a failure" in a development build. Left unchecked for
   release 3: a screen reader, macOS, Linux, a release build under load with checks on, and keyboard use of the run
   and script menu items after messages were sent.
4. Close what release 2 left open: NFR-1 with a production UI, a proxy, TLS (`wss://`), a screen reader, macOS and
   Linux (plan §15). A pull request runs CI on Linux and macOS; a push to `streaming` does not.
5. No merge into `main` before releases 1 to 5 are done. The hosted migration comes before any release.
6. The owner looks at S14 and S15.
