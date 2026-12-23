# Migration plan: API Caffeine v2.0 (Flutter) to v3.0 (Tauri 2 + Rust + React)

Status: **draft for approval** (2026-12-19). No app code is written until the user approves this file.
Inputs: `INVENTORY.md`, `PARITY.md` (gate `plan` met), `DECISIONS.md` (D1-D13), `BASELINE.md`.
Baseline commit: `fc84ee7` (v2.0). Branch: `feature/tauri-migration`.

## 1. Ground rules

- New app lives at the repo root since 2026-12-23 (it was in `tauri/`). Flutter (now in `flutter/`) stays buildable and releasable until the user approves its removal. It is the oracle and the rollback.
- Port behaviour, not bugs. Old bugs go to `migration/BUGS.md`; the user decides.
- Supabase schema, RLS and RPCs do not change. Both apps use them at once.
- Fixtures come from running the Dart code (`test/migration/`), never from reading it. Rust tests read the same files in `migration/fixtures/`.
- Row status moves `todo` -> `ported` (fixtures and tests pass) -> `verified` (compared in both real apps, evidence noted). A row that cannot be checked here (macOS, Linux, live account) stays `ported`.
- Suggest a Flutter feature freeze except for fixes. Any new Flutter behaviour gets a PARITY row the same day.
- Each slice ends only when its checks (section 4) pass, `PARITY.md` and `STATE.md` are updated, and the user has been told what was not checked.
- Publishing, signing with the user's keys, pushing, and deleting Flutter code each need an explicit yes.

## 2. Target layout

```
tauri/
  package.json, vite.config.ts, tsconfig.json, oxlint config
  src/
    app/            router.tsx, shell, providers, session gate
    lib/{ipc,supabase,ui}     typed command wrappers, Supabase client, shared widgets and tokens
    modules/<name>/ <name>.ts is the only file others import; routes, stores, queries, screens, widgets
  src-tauri/
    Cargo.toml (workspace), tauri.conf.json, capabilities/
    crates/core/    ported logic, no tauri dependency, same module names as lib/modules
    src/commands/   thin #[tauri::command] wrappers
migration/fixtures/ JSON written by Dart exporters, read by Rust and TypeScript tests
test/migration/     Dart fixture exporters
```

Module names stay as in `lib/modules` so the two codebases can be compared file by file.

## 3. Slices

Each slice is a user-visible capability. "Fixtures" lists what the Dart side must export first.

### Slice 1: Shell and toolchain (thin but complete)
- **Rows:** SHL-01..07, SHL-08 (change), SET-01..03 (theme, defaults, proxy), PLT-02 (change).
- **Build:** scaffold Tauri 2.13.1 + React 19 + Vite + TS; oxlint; design tokens from `lib/core/ui/theme/` (orange `#FF6A00`, dark primary `#FF6A00`, light `#B84D00`, method and status colours); bundled fonts (Google Sans Flex, Inter, JetBrains Mono); nav rail, top bar, status bar, empty welcome screen; TanStack Router with memory history (D12); Zustand store; one Rust command that reads and writes a settings value; Settings screen working end to end; minimum window size.
- **CI:** `.github/workflows/build-tauri.yml` builds NSIS, DMG, AppImage and deb on three OSes. v3 tags must not also trigger `build-desktop.yml`.
- **Fixtures:** settings defaults and value ranges.
- **Done:** packaged app launches on Windows here and on macOS and Linux in CI; first installer size, cold start and idle memory recorded in `BASELINE.md` beside the Flutter numbers.

### Slice 2: Risk spikes (can invalidate the plan)
1. **HTTP fidelity:** reqwest 0.13.5 vs dio against one local echo server: HTTP/2 vs 1.1, redirect count and method rewriting, default headers, env proxies, timeouts, cancel. Settle the client config.
2. **5 MB JSON in CodeMirror:** parse off the UI thread, open without freezing, search and copy.
3. **Stdio process kill:** spawn a child tree and kill it cleanly with process-wrap on Windows, plus a macOS and Linux check in CI.
4. **GitHub sign-in by deep link:** browser out, `api-caffeine://auth-callback` back, single-instance forwarding the URL.
5. **Reading old secrets:** DPAPI `flutter_secure_storage.dat` and older `*.secure` files on Windows from a real v2.0 profile; macOS Keychain and Linux libsecret read paths.
- **Output:** `migration/SPIKES.md` with measurements and a go/adjust/stop recommendation per spike.

### CHECKPOINT (after slice 2)
I report measurements (size, cold start, memory, 5 MB open time) against the Flutter baseline and the spike results. **The user decides whether to continue.** The size gain may be small (v2.0 zips are 16-27 MB); this checkpoint is where that is judged honestly.

### Slice 3: Auth, organization, team, project, audit, realtime
- **Rows:** AUT-01..11 (AUT-08 change), ORG-01..10, team, project, audit rows.
- **Build:** Supabase client in `lib/supabase`; session stored in the new secret store; session gate; login, create-account, code confirmation, forgot-password, GitHub flow with "Waiting for GitHub" and Cancel; account dialog and avatar; organization switcher, invitations (`api-caffeine://invite/<token>`, waits until signed in), roles, banners; realtime and presence into the Query cache and a presence store; switching organization or project closes tabs and asks first when edits are unsaved.
- **Tests:** the scenarios in `test/integration/` (auth_repository, collaboration, supabase_repositories) reused against local Supabase; `supabase test db` still passes.
- **Done:** two clients see each other's changes and presence; a lowered role shows the banner.

### Slice 4: Collections, environments, device secrets
- **Rows:** COL-01..04, ENV-01..04, secret rows.
- **Build:** collection tree, `Ctrl+K` filter, context menu, overview page; environment manager, variable table with secret masking; Rust secret store; delete closes open tabs and drops their edits, also when a teammate deletes.
- **Fixtures:** variable resolution (nested, unresolved, secret, disabled).
- **Done:** conflict "Load theirs / Overwrite" works from a second client; secret values never reach Supabase or the audit log.

### Slice 5: Requests and response viewer (first internal beta)
- **Rows:** REQ-01..11, RSP-01..06, SHL-09..14 as they apply.
- **Build:** method selector, URL field with `{{var}}` autocomplete and amber unresolved chips, Params / Headers / Auth / Body tabs, send and cancel (`Ctrl+Enter`), save, unsaved markers, tabs with draft recovery (written by Rust), status chip, time and size, Body and Headers tabs, `Ctrl+F` search, copy, loading and error states (timeout, DNS, invalid URL), schema tests, mind map.
- **Fixtures:** request building and variable substitution, schema validator including the lookaround regex (`response_schema_validator.dart:146`), JSON formatting and UTF-16 index cases.
- **Done:** same flows driven in both apps against one echo server; 5 MB response stays responsive. **First internal beta** under the `.beta` identifier.

### Slice 6: Import
- **Rows:** IMP-01..03.
- **Build:** cURL parser and Postman v2.1 import in Rust; import dialog with imported/skipped summary.
- **Fixtures:** every sample cURL and Postman file the Dart tests use, plus their outputs.

### Slice 7: Pipelines
- **Rows:** PIP-01..08.
- **Order:** engine (Rust) first, then editor, then run console.
- **Fixtures:** the existing pipeline tests become fixtures; extra cases for cancellation, redaction and bounded previews.
- **Risk:** Dart kills isolates, Rust needs cancellation checks inside loops.
- **Size (measured 2026-12-20):** 12.5k Dart lines (about 5k in services, 1.7k in `pipelines_screen.dart`). Built in sub-slices like slice 3, each with its own checks:
  - **7a Engine, references:** expression parser, reference and value resolver, binding extractor, sensitive paths, assertions, redactor (pure Rust, Dart fixtures).
  - **7b Engine, runner:** overrides (URL, query, headers, body), request preparer, preflight, runner with cancellation, execution service, commands.
  - **7c Editor:** repository (Supabase), list, create dialog, step list and inspector, field browser, drafts and leave guard, shortcuts.
  - **7d Run console:** run controller, console, step results, outputs, assertion summaries.

### Slice 8: MCP Lab
- **Rows:** MCP-01..10, PLT-01, PLT-03 (change).
- **Order:** stdio and approvals, then Streamable HTTP and SSE, then tools / resources / prompts, then monitor (transcript, Network, Console).
- **Fixtures:** trust digest (HMAC-SHA-256 over `jsonEncode` output, must match byte for byte), frame redaction, protocol era handling. The real-process scenario groups are reused with `rmcp` 3.16.0 only as a test server.
- **Done:** process trees die on disconnect on all three OSes; approval needed once per device; old approvals still valid after import.

### Slice 9: Data import and cutover readiness
- **Parts:** 9a data importer (done), 9b unsaved-work close handling (SHL-09), 9c shortcuts, accessibility, performance and remaining SHL/PLT rows, then cutover.
- **Rows:** DAT-01..03 (DAT-03 change), PLT-*, remaining SHL.
- **Build:** first-run importer (read-only, repeatable, writes its marker last, never logs values) for `flutter.`-prefixed preferences and the secret keys listed in `DECISIONS.md`; report anything unreadable; detect old guest sessions and tell the user to sign up in Flutter first; unsaved-work close handling; full shortcut set; accessibility pass; performance pass.
- **Done:** importer tested on copies of a real profile, an empty one and a corrupt one, each run twice.

## 4. Checks after every slice

Rust, from `src-tauri/`:
```
cargo fmt --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
Web, from the repo root:
```
npm run typecheck && npm run lint && npm test
python <skill-dir>/scripts/parity.py migration/PARITY.md
```
Plus: Flutter `flutter analyze` and `flutter test` still green; end-to-end on the **packaged** app, not dev mode; side-by-side visual check in dark and light at 1024x640 and 1280x800 against the 72 design-audit images.

## 5. Cutover (phase 5)

- Gate: `parity.py migration/PARITY.md --gate cutover` (every row verified or approved exception).
- Release as NSIS, DMG, AppImage and deb; manual updates (updater is a later decision, it needs a signing key the user owns).
- Rollout: internal beta -> public beta -> v3.0.0. v2.0 download stays available; old data is never touched.
- Release notes: install v3.0 beside v2.0, sign in once, secrets and settings are imported, delete the old folder when satisfied.
- Add the new app's callback URL to the Supabase redirect list (the user's action on the hosted project).
- Removal of Flutter code only after v3.0 has held up in real use, and only on the user's yes.

## 6. Repo files to change (when the user approves the matching slice)

New: `tauri/`, `test/migration/`, `.github/workflows/build-tauri.yml`.
Update: `agents.md` (stack, commands, state, code style), `docs/ARCHITECTURE.md`, `docs/PRD.md` section 9, `.gitignore`. Flutter rules stay until cutover.
Unchanged: `lib/`, existing tests, `supabase/migrations/`.

## 7. Risks (with first evidence point)

| # | Risk | Where it is checked |
|---|---|---|
| 1 | HTTP fidelity (reqwest vs dio) | Slice 2 spike 1, slice 5 |
| 2 | MCP processes and transports | Slice 2 spike 3, slice 8 |
| 3 | Pipeline cancellation and redaction | Slice 7 |
| 4 | UTF-16 indexing (144 sites), JSON encoding (62), regex lookaround, trust digest | Fixtures in slices 5, 7, 8 |
| 5 | macOS: unsandboxed build, `setsid` removed, reading old container may prompt | Slice 8, slice 9, manual check on a real Mac |
| 6 | WebView2 memory and size gains smaller than hoped | Slice 1 numbers, checkpoint |

## 8. Not yet measured or confirmed

- Flutter release cold start, idle memory, 5 MB JSON open time (needs the user's `SUPABASE_URL` and `SUPABASE_ANON_KEY`).
- Rows still to finish in `PARITY.md`: full shortcut list, empty/loading/error states, how to split `response_result_view.dart` and `pipelines_screen.dart`, accessibility.
- macOS and Linux behaviour can only be confirmed on real machines or VMs.
