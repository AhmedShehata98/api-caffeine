# Feature Handoff: GraphQL requests

- Feature ID: not assigned
- Stage: implementation
- State: ready-for-handoff (slice 1)
- Updated: 2026-12-28
- Next responsible role: the owner, to try slice 1 and decide on commit and pull request

## Objective and scope

- Objective: write, send and debug GraphQL operations inside collections, with help from the server's schema.
- In scope: core request, introspection and schema docs, schema from a file, click-to-build queries, pipelines, subscriptions, Postman GraphQL import.
- Out of scope: see [feature-specification.md](feature-specification.md) §7.

Requirements, states and protocol rules: [feature-specification.md](feature-specification.md).

## Decisions and constraints

| Decision | Status | Source / rationale |
| --- | --- | --- |
| A request type inside collections, `GQL` pill | confirmed | user answer, 2026-12-27 |
| Right pane switches between Response and Schema | confirmed | user answer, 2026-12-27; three columns do not fit at 1024 px |
| All four extras are in scope, one slice each where possible | confirmed | user answer, 2026-12-27 |
| Frontend work starts from `main` after [PR 8](https://github.com/AhmedShehata98/api-caffeine/pull/8) is merged | confirmed | user answer, 2026-12-27; PR 8 moves 390 files |
| No new table; a trigger stops older versions from erasing a query | confirmed | approved plan |
| Introspection reuses `send_request` | confirmed | approved plan; same proxy, auth and secret checks, no new command |
| Schema loads only on a click | confirmed | approved plan; avoids sending a token to a half-typed host |
| New packages: `graphql`, `cm6-graphql`, `@codemirror/lint`, `@codemirror/autocomplete`; `tokio-tungstenite` in slice 5 | confirmed | approved plan |
| User reviews the screens before any UI is built | confirmed | approved plan |
| Mockup screens approved, including Docs and Build, the Connection tab and the `GQL` colour | confirmed | user, 2026-12-28: "approved screeens" |
| GraphQL steps in pipelines count as holding secrets, like raw bodies, until slice 4 | proposed | a query can contain a literal password |
| HTML mockups replace the Stitch screens | confirmed | user answer, 2026-12-27; six Stitch calls timed out without a screen |
| Schema has two views, Docs and Build | confirmed | found while drawing G1 and G6; both need the same pane |
| A Connection tab holds the subscription URL and payload, only for subscriptions | confirmed | mockup G7 |
| `GQL` pill colour: `#F472B6` dark, `#A8177A` light | confirmed | mockups |
| Slice 5 builds the WebSocket engine in `crates/core/src/websocket.rs`, to the contract in [the Streaming plan](../streaming/IMPLEMENTATION_PLAN.md) §9 | confirmed order, proposed contract | user reply, 2026-12-29 |

Streaming release 1 (SSE) now goes before GraphQL slices 2 to 5 (owner, 2026-12-29). The WebSocket engine of
slice 5 is already built, in `crates/core/src/websocket.rs` (owner, 2026-12-29); slice 5 adds subscriptions on it.

## Technical context

- Request model and body building: `src-tauri/crates/core/src/request.rs`, sending: `send.rs` and `http.rs`.
- Row mapping: `toSavedRequest` and `toRow` in the requests module's `models.ts`. An unknown `body_type` is read as `none` there and in Flutter v2.
- Postman import: `src-tauri/crates/core/src/import.rs`; body mode `graphql` is now imported (not as in the Flutter app).
- Pipelines branch on `BodyType` in `pipeline/prepare.rs`, `preflight.rs`, `overrides.rs`, `sensitivity.rs` and `editor.rs`.
- Core: `graphql.rs` builds the body and reads the reply; `ResponseMeta.graphql` carries the outcome and up to 100 errors. `{{variables}}` inside JSON strings are escaped by `apply_json` in `variables.rs`.
- `CodeView` drops CodeMirror's `Mod-Enter` binding, so `Ctrl+Enter` only sends.
- UI: `src/modules/graphql/` (editor, errors list, operation checks); `src/modules/requests/` uses it through `graphql.ts`.

## Designs

Open [mockups/index.html](mockups/index.html) in Edge or Chrome (the Claude app's browser pane cannot show the screens inside it). It lists every screen, with switches for dark or light and for the window size.

| # | Screens |
| --- | --- |
| G1 | Editor with schema docs: side by side, stacked (the app's default layout) |
| G2 | Successful response, several operations, no operation chosen |
| G3 | Request error, partial data (Body and Errors), not GraphQL, invalid variables, problem in the query |
| G4 | Schema not loaded, loading, introspection off, access refused, could not load, from a file |
| G5 | New menu, collection tree, collection overview |
| G6 | Click-to-build |
| G7 | Subscription connecting, live, closed with an error, connection settings |
| G8 | Pipeline step: variables, edit a variable, checks |
| G9 | Editor in the light theme |

The pages are static output made from the app's own components and styles. Buttons in them do nothing. They load fonts and the logo from `src/assets/`. The script that made them is not kept; the app does not use these files.

## Progress and verification

Slice 1 is built. Branch `feature/graphql`, on `main` at `5a53456` (PR 8 merged). Committed on the branch for review.

- Database: migration `20261228000000_graphql_body_lock.sql` with rollback and pgTAP test. Applied to the local database only.
- Core: request body, reply reading, Postman import, TypeScript types.
- UI: create menus, `GQL` pill, query and variables editor, operation picker, outcome chip, Errors tab with jumps to the query and the response, not-GraphQL notice. GraphQL requests are left out of pipeline pickers.
- Verified 2026-12-28: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test --workspace`, `npm run typecheck`, `lint`, `test` (518 passed, 15 skipped), `build`, and `supabase test db` (339 tests, run before the merge of `main`).
- Tried in the running app against a local test server: send, several operations, invalid variables, partial data, request error, not GraphQL, subscription refusal, save, reload, reopen, light theme. A large number was sent as typed.
- Not done: the `graphql-e2e.mjs` script and the new screens in `a11y-e2e.mjs` from the plan; a keyboard-only pass; a look at 1024 × 640; a check against a public GraphQL API.

## Risks and blockers

- The migration must reach the hosted database before a version with GraphQL is released. Needs the owner's explicit yes.
- Until slice 2 the editor does not underline syntax or schema errors (FR-10).
- The pull request also lowers the default window height in `src-tauri/tauri.conf.json` from 800 to 768, at the owner's request; it is not part of GraphQL.

## Next steps

1. The owner tries slice 1.
2. Review and merge the slice 1 pull request.
3. Slice 2: introspection, schema docs, schema file, autocomplete and validation.
