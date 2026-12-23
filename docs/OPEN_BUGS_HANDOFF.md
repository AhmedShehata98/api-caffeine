# Open bugs hand-off

2026-12-23. Covers the Tauri app (`src/`, `src-tauri/`) at branch `feature/m3-ui-improvements`,
[PR #5](https://github.com/AhmedShehata98/api-caffeine/pull/5). Every bug here is **not fixed**. The PR
does not cause them; they were there before it.

**Start with 1 and 2.** They cost users the most, and 2 to 4 share one fix.

How sure each one is:

- **Seen**: the failure was observed in the running app.
- **Read**: the code path was followed and leads there, but nobody has reproduced it. Reproduce it first.

| # | Bug | Severity | Certainty |
| --- | --- | --- | --- |
| 1 | `npx` cannot start an MCP server on Windows | High | Seen when compared with Flutter on 2026-12-21; code unchanged |
| 2 | Signing out drops unsaved requests silently | High | Read |
| 3 | Closing the window drops unsaved requests and environment edits silently | High | Read |
| 4 | Switching project can drop unsaved environment edits silently | Medium | Read |
| 5 | Pipelines are blocked after switching project | Medium | Same state seen after a delete; the switch itself is read |
| 6 | View-only members get pipeline actions that do not work | Medium | Read |
| 7 | cURL import misreads combined short flags | Medium | Read, pinned by a fixture |
| 8 | An `https://` proxy is used as `http://` | Medium | Read |
| 9 | A redirect without `Location` shows an error, not the response | Low | Read |
| 10 | Invalid proxy addresses are accepted | Low | Pinned by a fixture |
| 11 | Removing the last query value can cut the URL fragment | Low | Pinned by a fixture |
| 12 | A dated `Retry-After` in the old format counts as zero | Low | Pinned by a fixture |
| 13 | A crash of the app leaves MCP servers running on macOS and Linux | Medium | Seen in a Linux container on 2026-12-22 |

"B" numbers refer to [migration/BUGS.md](../migration/BUGS.md). Bugs 1 and 6 to 12 copy the Flutter app on
purpose, because the migration ported behaviour as it was. Fixing them needs the maintainer's yes, and for
those with a fixture, a change to the expected result too.

## Bugs that lose work

### 2. Signing out drops unsaved requests silently

- **Happens:** edit a request, do not save, sign out from the account dialog. All request tabs close with no
  question.
- **Cause:** `src/app/wiring.ts` sets `setConfirmAccountChange(confirmLeavingPipelines)`, which only knows about
  pipelines. The session listener below it then calls `closeAll()`.
- **Done when:** sign-out asks if any request or environment has unsaved edits, and Cancel keeps both the
  session and the tabs.

### 3. Closing the window drops unsaved requests and environment edits silently

- **Happens:** same as above, but close the window.
- **Cause:** `src/app/closeGuard.ts` also asks through `confirmLeavingPipelines` only. For requests this copies
  Flutter (see 9b in [STATE.md](../migration/STATE.md)), so it is a choice to change, not an oversight.
- **Alternative to asking:** `keepUnsavedTabs` in `src/modules/requests/recovery.ts` already stores unsaved
  requests on the device when access to a project is lost. It could do the same on close.

### 4. Switching project can drop unsaved environment edits silently

- **Happens:** edit a variable, switch project from the top bar, then choose an environment there or leave the
  section.
- **Cause:** `setConfirmProjectSwitch` in `src/app/wiring.ts` counts request tabs only. In
  `EnvironmentsScreen.tsx`, `edits` survive the switch but `selected` becomes null, so `unsaved` is false and
  the next action clears them without asking.
- **Also check:** a teammate deleting the environment that is being edited reaches the same state.

### Suggested fix for 2, 3 and 4

The edits live in component state, so nothing outside the screen can see them. Move them, or just an
"unsaved" flag, into the environments module and expose it through `environments.ts`. Then let `wiring.ts` build
one question from requests, environments and pipelines, and use it for switching, signing out and closing. Keep
module boundaries: only `src/app` may combine modules.

## Pipelines

### 5. Pipelines are blocked after switching project

- **Happens:** select an environment, switch project, open a pipeline. Run is disabled with "Selected environment
  is missing or inaccessible." The top bar says "No environment". Choosing one clears it.
- **Cause:** `useActiveEnvironmentId` in `src/modules/environments/queries.ts` holds one id for the whole app and
  is not changed on a switch. `usePreflight.ts`, `PreviewDialog.tsx` and `variables.ts` treat an unknown id as
  missing, while `useActiveEnvironment` treats it as none.
- **Decision needed:** remember the choice per project (recommended, so switching back restores it) or clear it on
  every switch.
- **Related:** commit `f9024f4` fixed the same symptom after deleting the selected environment. Keep its tests in
  `src/app/content.test.tsx` passing.

### 6. View-only members get pipeline actions that do not work (B20)

- **Happens:** a project viewer sees Create, Rename, Duplicate and Delete enabled. Create and Rename fail with a
  server error. Delete removes nothing and reports no failure.
- **Cause:** `src/modules/pipelines/PipelinesScreen.tsx` never reads `useCanEdit`. In `supabaseRepository.ts`, a
  delete that row-level security filters out is not an error.
- **Fix:** disable them with `viewerTooltip`, as `EnvironmentsScreen.tsx` does. Check the step editor and "Add to
  pipeline" in the sidebar as well. The server already refuses the changes, so this is not a security hole.

## MCP Lab

### 1. `npx` cannot start an MCP server on Windows (B23)

- **Happens:** add a STDIO server with the command `npx`. Connecting fails with "Could not start the MCP server
  process." Many MCP servers are documented as `npx …`, so this hits new users first.
- **Cause:** `src-tauri/crates/core/src/mcp/launcher.rs` tries the bare name before the `PATHEXT` endings, so it
  finds npm's shell script instead of `npx.cmd`.
- **Fix:** on Windows, for a name without an ending, try `PATHEXT` first. Launch approval stores the resolved path,
  so expect the app to ask for approval again, and check that arguments with spaces and quotes still arrive intact.
- **Workaround to try:** `npx.cmd` as the command. Not tested.

### 12. A dated `Retry-After` in the old format counts as zero (B24)

- **Cause:** `mcp/error.rs`, status 429: a date containing `-` gives zero on purpose, to match Dart.
- **Fix:** use the parsed date. Fixture: `mcp_8c.json`.

### 13. A crash of the app leaves MCP servers running on macOS and Linux

- **Happens:** only when the app is killed. A normal close ends them, and on Windows they always end.
- **Fix:** needs a watchdog; none is built. See "CI findings" in [STATE.md](../migration/STATE.md).

## Requests, import and settings

### 7. cURL import misreads combined short flags (B14)

- **Happens:** `curl -sX POST https://api.test` loses the method, and `POST` becomes the URL.
- **Cause:** `src-tauri/crates/core/src/import.rs` judges a token such as `-sX` by its first two characters.
- **Fix:** walk the flags one by one, and give the rest of the token, or the next one, to the first flag that takes
  a value. Fixture: `import.json`.

### 8. An `https://` proxy is used as `http://` (B5)

- **Cause:** `proxy_host` and `build_client` in `src-tauri/crates/core/src/http.rs` keep only host and port, and use
  8080 when the port is missing. Any user name and password in the address are dropped too.
- **Compare:** `mcp/http.rs` passes the full address, so MCP Lab and normal requests treat the same setting
  differently.

### 9. A redirect without `Location` shows an error, not the response (B4)

- **Cause:** the redirect loop in `http.rs` returns "Something went wrong."
- **Fix:** return the response as it came.
- **Decision needed:** 307 and 308 are not followed for POST, PUT, PATCH and DELETE. Most clients follow them.

### 10. Invalid proxy addresses are accepted (B1)

- **Happens:** `http://host with space` or `http://host:99999` can be saved in Settings.
- **Cause:** the parser in `src-tauri/crates/core/src/settings.rs` copies Dart. Fixture: `settings.json`.

### 11. Removing the last query value can cut the URL fragment (B19)

- **Happens:** in a pipeline step, `https://h/#a?b=1` becomes `https://h/#a`.
- **Cause:** `pipeline/prepare.rs` cuts at the first `?`, even inside the fragment. Fixture:
  `pipeline_7b_prepare.json`.

## Not bugs, but open

- **Missing against the PRD:** resource subscribe in MCP Lab (B26) and the help button in the rail (B27).
- **Import names:** a request with a template URL is named after the whole URL (B15).
- **Design decision:** MCP Lab switches views with a segmented button; Material 3 suggests tabs.
- **Tests that failed once and passed alone:** `pipelines.test.tsx` and `projectRealtime.integration.test.ts`.
- **Never tested:** a screen reader, touch input, and the app by hand on macOS or Linux.

The other entries in `BUGS.md` are already handled safely in the Tauri app or are rare differences that nobody is
likely to meet.

## Working on these

1. Read [agents.md](../agents.md), and [ui-guidelines.md](design/ui-guidelines.md) for anything visible.
2. Write a test that fails first, then fix.
3. Run `npm run typecheck`, `npm run lint`, `npm test`. For Rust, from `src-tauri/`: `cargo fmt --all --check`,
   `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`.
4. For a "B" bug, update its row in `migration/BUGS.md`. The fixture exporters are in `flutter/`, which exists only
   on the maintainer's machine, so record a deliberate difference in the Rust test instead of regenerating.
5. Remove the bug from this file in the same commit. Delete the file when it is empty.
