# Cutover checklist (phase 5)

Written 2026-12-22 after slice 9. The branch and two beta tags are pushed; nothing has been published or signed. Each step marked **needs your yes** waits for an explicit yes from the maintainer.

## Where we stand

- All slices are built. `PARITY.md`: 89 of 93 in-scope rows are `ported`, 1 is `verified`, 3 are `todo` (PLT-01 to PLT-03: macOS sandbox, installers, native process groups). AUT-08 is `ported`: the importer notices an old guest session and the dialog says to sign up in Flutter first.
- `python .claude/skills/flutter-to-tauri/scripts/parity.py migration/PARITY.md --gate cutover` fails today: it wants every row `verified` or an approved exception.
- `ported` means built and tested (unit, fixture or real-window script on Windows). `verified` means the row was also driven in the packaged app, next to the Flutter app where that makes sense, and the evidence is written in the row.
- macOS and Linux have never run the app itself. CI passes its tests on all three systems (run 51139185819).
- Tag `tauri-v3.0.0-beta.2` built the Windows, Linux and Arch installers. It has no DMG: GitHub had no free arm64 Mac (see STATE.md, "CI macOS runners").

## What the workflow does now

`.github/workflows/build-tauri.yml`:

- **check** (Windows, Linux, macOS): typecheck, oxlint, vitest, UI build, `cargo fmt`, clippy with `-D warnings`, `cargo test --workspace`, then the slice 2 process-kill spike. macOS runs on an Intel runner while GitHub is short of arm64 Macs.
- **bundle** (only for tags `tauri-v*`): Windows `.exe` (NSIS) and `.msi`; macOS DMG for Apple Silicon only (no Intel Macs); Linux AppImage, `.deb` (Debian, Ubuntu) and `.rpm` (Red Hat, Fedora, SUSE). Each installer is its own download on the run page, not zipped. Nothing is published.
- **bundle-arch** (same tags): Tauri has no pacman bundler, so an `archlinux` container builds the release binary and `makepkg` packs it with `packaging/arch/PKGBUILD` into `api-caffeine-<version>-1-x86_64.pkg.tar.zst`. First built by `tauri-v3.0.0-beta.2`; not installed on an Arch machine yet.
- New in this step: the bundle job stops when the `SUPABASE_URL` or `SUPABASE_ANON_KEY` repository secret is empty, and passes them to the build as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Without them an installer would open on the "missing Supabase values" screen.
- It is the only workflow. `build-desktop.yml` (Flutter, tags `v*`) was deleted from this branch and disabled on GitHub on 2026-12-23; `gh workflow enable build-desktop.yml` turns the copy on `main` back on.
- If a macOS job ends after 15 minutes with "The job was not acquired by Runner", no code ran: GitHub had no Mac free. Run it again with `gh run rerun <run-id> --failed`.
- Installers are unsigned. The `.msi` and `.exe` are separate formats of the same app; do not install both. Windows shows SmartScreen and macOS shows Gatekeeper until signing is set up.

## Steps, in order

1. **Push the branch** (done 2026-12-22). CI runs `check` on all three systems.
2. **Repository secrets** `SUPABASE_URL` and `SUPABASE_ANON_KEY`: you added two keys on 2026-12-22. The workflow expects exactly these names. Only the anon key; never the service-role key.
3. **Beta identifier** (decided 2026-12-22): no `.beta`. Betas and v3.0.0 use identifier `io.github.ahmedshehata98.api-caffeine` and scheme `api-caffeine`. A beta install therefore takes over `api-caffeine://` links from the Flutter app on that machine.
4. **Hosted Supabase redirect list** (your action): add `api-caffeine://auth-callback` (and `api-caffeine-beta://auth-callback` for a beta). GitHub sign-in on the hosted project needs it.
5. **Tag a beta** (each tag needs your yes). `beta.1` built nothing and `beta.2` everything but the DMG, both for lack of a Mac. `tauri-v3.0.0-beta.3` built all four artifacts (run 51179289342).
6. **Install and test the packaged app** on each system (see the matrix below). Record evidence in `PARITY.md` and move rows to `verified`.
7. **Upgrade test from a real v2.0 profile** on a Windows machine: install v2.0, sign in, add an environment secret, an MCP server with a secret and an approval, then start v3.0 and check the import dialog and that nothing asks again. The importer is unit-tested and was run on a copy of this machine's profile (a guest session, so no secrets of those kinds were in it).
8. **Signing** (needs your yes, and your keys): Windows code signing, macOS Developer ID and notarization. Without it, installers work but warn.
9. **Public beta, then `v3.0.0`** (each needs your yes). Keep the v2.0 download.
10. **Docs**: update `agents.md`, `docs/ARCHITECTURE.md` and `docs/PRD.md` §9 to the Tauri stack. They still describe Flutter and stay that way until you approve the switch.
11. **Remove Flutter** only after v3.0 has held up in real use, and only on your yes.

## Release notes (draft)

- Install API Caffeine 3.0 beside 2.0. Both can stay installed.
- Open 3.0 and sign in once. Your sign-in is not copied.
- Settings, MCP Lab preferences, last project, unsaved requests, environment secrets, MCP server secrets and MCP launch approvals are copied from 2.0 on first start. A dialog says what was copied and what was not. 2.0 is not changed.
- If you used 2.0 as a guest, sign up in 2.0 first (GitHub or email), then sign in to 3.0.
- Delete the old 2.0 folder when you are satisfied. 3.0 never deletes it.
- On macOS, 3.0 is not sandboxed (it needs process groups to stop MCP servers cleanly). On Linux, secrets use the system keyring.

## Verification matrix (what turns `ported` into `verified`)

Existing real-window scripts (Windows, local Supabase) in `migration/spikes/e2e/`. Run from the repo root with the dev app, or point them at the packaged app started with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`.

| Area | Script | Still needed by hand |
|---|---|---|
| Sign-in, account | `auth-e2e.mjs`, `github-e2e.mjs` | GitHub flow on macOS and Linux |
| Organizations, teams, projects | `org-e2e.mjs` | Second client: lowered role, removal |
| Collections, environments | `content-e2e.mjs` | Conflict dialog from a second client |
| Requests, response, import | `requests-e2e.mjs`, `import-e2e.mjs` | Native Postman file dialog; side by side with Flutter against one echo server |
| Pipelines | `pipeline-*-e2e.mjs` | Close with unsaved edits in the real window |
| MCP Lab | `mcp-e2e.mjs`, `mcp-tools-e2e.mjs`, `mcp-resources-e2e.mjs`, `mcp-monitor-e2e.mjs`, `mcp-close-e2e.mjs` | Network view with an HTTP server; Load full above 256 KiB; process trees on macOS and Linux |
| Shell, themes, fonts, motion | `shell-e2e.mjs` | Light theme of newer views by eye; 1024x640 and 1280x800 against the design-audit images |
| Accessibility | `a11y-e2e.mjs` | Screen reader run |
| Data import | unit tests, `a_real_profile_copy` | Packaged upgrade test (step 7) |
| Platform rows PLT-01 to PLT-03 | none | Installers built by CI; MCP stdio on macOS and Linux; macOS unsandboxed run |

## Open exceptions to approve before the gate can pass

These are differences the maintainer has not yet been asked to accept as final:

- Tab list close buttons fail axe's `aria-required-children` (STATE 9c).
- Reduced motion follows `prefers-reduced-motion` only, not the OS accessible-navigation flag.
- Older `*.secure` secret files and macOS/Linux old secrets are not imported (reported as skipped).
- D19 and D20 (variable resolution in two places; schema test, mind map and drafts in Rust) were recorded, not asked.
