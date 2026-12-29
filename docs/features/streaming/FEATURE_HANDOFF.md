# Feature Handoff: Streaming

- Feature ID: not assigned
- Stage: implementation
- State: release 1, slices 0 to 3 built on local branches, not pushed, not released
- Updated: 2026-12-29
- Next responsible role: the owner, to try it and decide on pushing; then the engineer for slices 4 to 9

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
| WebRTC engine for data channels | pending | PRD Q2, spike SP-2 |
| Streaming SSE (release 1) goes now; release 2 (WebSocket) still waits for the engine from GraphQL slice 5 | confirmed | user answer, 2026-12-29; replaces "after GraphQL slices 2 to 5"; PRD Q3 |
| This round builds slices 0 to 3: speed spike, table and catalog, SSE engine, section with setup and Raw | confirmed | user answer, 2026-12-29 |
| The prototype test with three to five developers is skipped; the risk is accepted | confirmed | user answer, 2026-12-29 |
| A `{{variable}}` reference in a secret field is synced; a typed value stays on the device (plan P7) | confirmed | user answer, 2026-12-29 |
| Socket.IO library or own codec | pending | PRD R7, spike SP-4 |
| Socket.IO version 2 servers are not supported | proposed | PRD Q5 |
| No automatic reconnect by default | proposed | matches GraphQL FR-24 |

## Technical context

- An SSE reader exists in `src-tauri/crates/core/src/mcp/sse.rs`. It belongs to the MCP module and does not report comments, which FR-31 needs.
- `build_client` in `http.rs` uses the request timeout as the longest silence while reading. FR-32 needs its own value.
- GraphQL slice 5 builds the one WebSocket engine, with `tokio-tungstenite`, to the contract in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) §9. Streaming and Socket.IO reuse it.
- `mcp_servers` is the model for the new table: secret keys, roles, versions, live updates.
- New unsaved work must be added to `src/app-shell/unsavedWork.ts`.
- `docs/PRD.md` §4 lists WebSocket as a non-goal. Update it with the first code change, as was done for GraphQL.

## Progress and verification

- Completed: research from public docs, PRD, backlog, UX specification, prototype (second design), implementation plan (draft).
- Checked: see [UI_UX_SPEC.md](UI_UX_SPEC.md) §8.
- Built (2026-12-29): speed spike, table and catalog, SSE engine, section with setup and Raw, on `feat/streaming-catalog`, `-engine`, `-section`, `-raw`.
- Not done: user interviews, test with developers. Not checked: macOS, Linux, a screen reader, painting smoothness under load. The hosted database does not have the migration.

## Risks and blockers

- **Come back to it:** calls in the browser on Linux are a way around, not the goal. Look again at WebKitGTK 2.56 (planned for spring 2027) and before planning release 5. Full list: PRD §10.1.
- Linux: no WebRTC in the webview until WebKitGTK 2.56 (PRD R1). macOS: no fixed signing identity, so permission is lost with each update (PRD R8). The way around is decided in PRD §10.1; macOS gets a free fixed certificate (PRD D11). Nothing was run on either system.
- No current Rust library for Socket.IO (PRD R7).
- Socket.IO makes release 2 larger.
- The value of previews is a hypothesis until developers try the prototype (PRD §11).

## Next steps

1. Review and merge `feat/streaming-raw` (it holds all the slices). The hosted migration comes before any release.
2. Plan slices 4 to 9.
3. GraphQL slices 2 to 5, before Streaming release 2.
4. The owner looks at S14 and S15.
