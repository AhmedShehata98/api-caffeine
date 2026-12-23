# Decisions

All decided by the user on 2026-12-19 unless noted.

| # | Decision | Reason |
|---|---|---|
| D1 | Goal: web UI ecosystem, plus a smaller and faster app | User answer. Size gain is uncertain: v2.0 zips are already 16-27 MB |
| D2 | Frontend: React 19 + TypeScript + Vite | User request |
| D3 | Logic in Rust; UI in React; Supabase through `@supabase/supabase-js` | No official Rust Supabase SDK; Rust owns network, secrets, processes and pipelines |
| D4 | Route: side by side; Flutter stays releasable (2026-12-23: Tauri moved from `tauri/` to the repo root, Flutter into `flutter/`) | Flutter app is the oracle and rollback |
| D5 | New app identifier `io.github.ahmedshehata98.api-caffeine` (confirmed 2026-12-19), data imported on first run | Current `com.example` is a placeholder |
| D6 | v3.0 ships with full parity, including MCP Lab and Pipelines | User answer. Betas ship earlier beside Flutter |
| D7 | Versions: Tauri 2.13.1 (3.0 is alpha), React 19.3.1, TypeScript 7.1.2, Vite 8.4.4, Rust 1.100.1, Node 26.15.1 LTS | Latest stable checked 2026-12-19 |
| D8 | oxlint instead of ESLint | `typescript-eslint` does not support TypeScript 7 yet |
| D9 | `ts-rs` for generated types | `tauri-specta` 2 is a release candidate |
| D10 | No `rmcp` in the product; port the custom MCP transports | Flutter code uses only protocol constants from `mcp_dart` and captures raw frames itself |
| D11 | Supabase session is not imported; users sign in once | Rotating refresh tokens would sign users out of one app |
| D12 | Routing: TanStack Router with code-based module route trees and memory history; auth guard in `beforeLoad`; tabs and drafts stay out of the URL (approved 2026-12-19) | Typed params, guards and blockers; a desktop webview has no address bar |
| D13 | State: TanStack Query for server data (Supabase, realtime writes into its cache); Zustand, one store per module, for client state (tabs, drafts, active org/project/environment, layout, presence); Rust owns request, MCP, pipeline and secret state (approved 2026-12-19) | One owner per fact; Zustand works outside React for Tauri events and close handling |
| D14 | (approved 2026-12-19) HTTP client: reqwest 0.13.5 with `http1_only`, no `gzip` or `system-proxy` features, our own gzip decode and a manual redirect loop that copies the dart:io rules; default headers are reqwest's own (no User-Agent), per user 2026-12-19 | Spike 1: 61 of 62 scenarios match Dio. See SPIKES.md decisions A to C |
| D15 | (approved 2026-12-19) Response bodies go from Rust to the webview as raw bytes (`ipc::Response`); parse, format and big-body search stay in Rust | Spike 2: 5 MB in about 0.3 s to a painted editor |
| D16 | (approved 2026-12-19) MCP stdio launch uses process-wrap 11 with `JobObject` (Windows) or `ProcessGroup::leader()` (Unix) plus `KillOnDrop` | Spike 3: 5 of 5 on Windows; Unix not run |
| D17 | (approved 2026-12-19) The importer reads `flutter_secure_storage.dat` with DPAPI on a copy, never through the Flutter plugin | Spike 5; the plugin deletes a file it cannot decrypt |
| D18 | (approved 2026-12-19) The URL scheme stays `api-caffeine://` for v3 and betas; no `api-caffeine-beta://` | User decision. Consequence: while Flutter v2 and Tauri v3 are both installed, whichever registered the scheme last opens sign-in and invitation links (debug Tauri builds re-register it on every start). The identifier `io.github.ahmedshehata98.api-caffeine` still keeps the data apart |
| D19 | (2026-12-19) Variable resolution exists twice: Rust (`crates/core/src/variables.rs`, sends requests) and TypeScript (`environments/resolver.ts`, URL chips and the status bar). Both read `workspace.json`, written by the Dart resolver. Environment secret values are read into the webview with the environment list (as Dart held them in memory); the webview names an environment, never a storage key (`get_environment_secrets`). | The plan said secrets reach the webview only when revealed or edited; keeping the Dart edit semantics needs the values in the table. Slice 5 can tighten this by letting Rust resolve secrets at send time |

## Open

- macOS sandbox: Flutter is sandboxed; the Tauri app would not be, because MCP stdio needs process groups. Approved 2026-12-19 as `change` rows PLT-01 to PLT-03.
| D20 | (2026-12-20) Slice 5 puts these in Rust: the schema test runs inside `send_request` (the verdict comes back in `ResponseMeta.schemaTest`, so there is no "checking" state); the mind map is built by the `response_mind_map` command from the stored body; `response_json_location` finds where an issue is in the text the webview shows (UTF-16 offsets, as CodeMirror uses); unsaved request drafts are kept in `request_drafts.json` by Rust (`drafts.rs`) instead of a shared preference. CodeMirror 6 replaces `re_editor` (bodies, schema, response), `react-resizable-panels` the split pane. | Same rule as D15: parse and bounded work stay next to the body. Fixtures from the Dart code pin the schema test (200+ cases), json location (39) and the mind map (36) |
| D21 | (2026-12-20) Slice 6: parsing is in Rust (`import.rs`, `dart_uri.rs`), storing stays in TypeScript through the collections and requests public entries. The Postman file is chosen in Rust (`pick_postman_collection` uses `tauri-plugin-dialog` 2, a dependency the plan already listed) so the webview never gets file-system access; the file is read as UTF-8 with replacement characters, like Dart's `allowMalformed`. `dart_uri.rs` reproduces the part of Dart's `Uri.tryParse` that names a request (host, normalized path, when it returns null), pinned by 825 URLs run through Dart. | The old behaviour depends on Dart `Uri`; the `url` crate answers differently (B7) |
| D22 | (2026-12-20) Slice 7 is built in four sub-slices (7a engine references, 7b runner, 7c editor, 7d run console), as slice 3 was. The pipeline engine uses `serde_json::Value` (with `preserve_order`, so the first error in a map is the same as Dart's) instead of the hand-written `Json` type; the assertion path reads response bodies with the existing Dart-faithful `parse_json` and converts. | Pipeline definitions arrive as JSON from Supabase |
| D23 | MCP launch approvals (`mcp-trust:<user>:<server>`) are kept in the encrypted device store, not in preferences as in Flutter. The importer moves them there | Rust checks approval before it starts a process; one store for the key and the records |
| D24 | (2026-12-22) No `-beta` identifier, name or scheme: every build, beta included, uses `io.github.ahmedshehata98.api-caffeine` and `api-caffeine://`. Supersedes the plan line about a `.beta` identifier. User waits to check GitHub settings, then says when to push. | A separate beta identity would need its own redirect URL; the user chose one identity |
