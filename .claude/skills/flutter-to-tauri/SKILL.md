---
name: flutter-to-tauri
description: Migrate an existing, running Flutter/Dart app to Rust + Tauri v2 without losing behaviour or user data. Covers assessment, package and widget mapping, porting Dart logic to Rust, rebuilding the UI for the webview, parity testing against the live Flutter app, and cutover of installed users. Use whenever someone wants to move, port, rewrite or convert a Flutter or Dart desktop/mobile app to Tauri or to Rust with a web UI, asks how hard or risky that would be, wants one Dart module or service ported to the Rust side, is resuming a half-finished Flutter-to-Tauri port, or finds that settings, logins or secrets vanished after replacing a Flutter build with a Tauri one. Not for Tauri v1 to v2 upgrades, Electron to Tauri, or adding Rust to an app that stays on Flutter.
---

# Flutter to Tauri migration

The running Flutter app is the specification. It has users, stored data and years of
small decisions that nobody wrote down, and the port succeeds when those users cannot
tell what they lost. So the order is: learn what the app does, pin it with tests, move
it one slice at a time, and prove each slice against the original.

Three facts shape everything else:

- **The UI does not convert.** Flutter paints its own pixels; Tauri shows a webview.
  Every screen is rebuilt in HTML/CSS. Say this early, because it is usually most of
  the cost and people often expect a translation.
- **Pure Dart logic converts well**, but Dart and Rust disagree quietly about strings,
  remainders, map order and JSON. Compiling is not evidence of parity.
- **The new app starts with empty storage.** Flutter plugins save data in places Tauri
  never looks. Users are signed out and lose settings unless you import it.

## Pick the mode

| The user wants | Do |
|---|---|
| "Is it worth it / how hard?" | Phases 0-1, then report. Write no app code. |
| A plan | Phases 0-2 |
| The migration | All phases, one slice at a time |
| One module or service ported | Phase 3, then phase 4 for that slice only |
| To resume | Read `migration/STATE.md`, rerun the gate checks, continue |
| Missing data after switching | [references/data-cutover.md](references/data-cutover.md) first |

## Working agreements

- Put the new app in its own folder (default `tauri/` in the same repo) and leave the
  Flutter app building and releasable until the user approves its removal. It is both
  the oracle and the rollback.
- Follow the repo's own rules (CLAUDE.md, agents.md, architecture docs). If they mandate
  Flutter, the stack rules change but module boundaries and product rules usually stay;
  tell the user which rules need updating.
- Backends, database schemas and API contracts stay as they are. Two apps will use them
  at once during the migration.
- Dropping or changing behaviour is the user's decision. Record it; don't do it silently
  because something is awkward in a webview.
- Don't fix old bugs while porting. Port the behaviour, log the bug, and let the user
  decide. Otherwise an improvement can't be told apart from a regression.
- Check current versions and APIs (`npm view`, crates.io, v2.tauri.app) before you pin
  anything. Use the latest stable major, not an alpha. Examples on the web are often
  Tauri v1: `allowlist`, `@tauri-apps/api/tauri` and `tauri::api` are v1.

## Phase 0: Baseline

1. Check `git status`. Uncommitted work makes the baseline ambiguous: tell the user and
   agree on the commit to port from. Don't stash or commit it yourself.
2. Run the app's analyzer and tests and record the result. Failing tests can't act as an
   oracle, so list them.
3. If the user gave a measurable reason for moving (installer size, cold start, idle
   memory), record today's number from a **release** build. Without a before, nobody can
   say whether it worked.
4. Ask why they are migrating if it isn't clear. If the reason is something Tauri won't
   give them, such as identical rendering on every OS, say so now.

## Phase 1: Inventory

Run the scanner from the Flutter project root. It needs only Python 3:

```bash
python <skill-dir>/scripts/inventory.py . --out migration --seed-parity
```

It writes `migration/INVENTORY.md` and `inventory.json`: modules with size, layers and
dependencies, a port order, each package with a proposed replacement, native and semantic
risk spots with `file:line`, stored preference keys, and the folders where installed
copies keep user data. `--seed-parity` also drafts `migration/PARITY.md`.

The scanner reads text, not types. Read the flagged code, then add what it can't see:
behaviours inside screens, empty and error states, shortcuts, menus, focus order, window
behaviour, background work, and what happens offline. Use the product docs and the test
names, since tests are often the best list of edge cases. Where you can, run the app and
look.

Packages marked **UNMAPPED** need research before planning. See
[references/stack-mapping.md](references/stack-mapping.md).

Every row in `PARITY.md` gets a fate:

| Fate | Meaning |
|---|---|
| `keep` | Same behaviour |
| `change` | Deliberately different; needs the user's approval |
| `cut` | Dropped; needs the user's approval |
| `defer` | Not in the first release; needs the user's approval |

Gate: `python <skill-dir>/scripts/parity.py migration/PARITY.md --gate plan`

## Phase 2: Decide and plan

Settle these with the user once, with a recommendation, and record each in
`migration/DECISIONS.md` with its reason. They are costly to reverse.

1. **Frontend.** Default: TypeScript with Vite and a framework the team knows (React has
   the most ready components; Svelte and Solid ship less code). Choose Leptos or Dioxus
   only if an all-Rust codebase is worth more to them than mature editors, tables and
   accessible primitives. "Rust + Tauri" doesn't settle this, so ask.
2. **What lives in Rust.** Default: anything touching the network, disk, secrets,
   processes or heavy CPU, plus business rules. The webview keeps view state only.
   Exception: when a service has an official JS SDK and no official Rust one (Supabase,
   Firebase), using the JS SDK behind the same repository interface is normally cheaper
   than rewriting auth and realtime.
3. **Route.**
   - *Side by side* (default): build the Tauri app next to Flutter and switch at the end.
     Best for small and medium apps.
   - *Core first*: move logic to a Rust crate, call it from the **existing** Flutter app
     through `flutter_rust_bridge`, ship that, then replace the UI. Best for large apps
     that must keep releasing: the Rust core gets real use before the UI changes. It costs
     a temporary bridge.
4. **App identity** (bundle identifier, URL scheme, installer). This decides whether the
   new build replaces the old one or sits beside it. Read
   [references/data-cutover.md](references/data-cutover.md) before choosing.

Then write `migration/PLAN.md`: slices in dependency order, each a user-visible capability
rather than a layer, each with its parity rows, fixtures and definition of done. Keep
existing module names so the two codebases can be compared.

Make slice 1 thin but complete: one real screen, one Rust command, one stored value,
packaged and launched on every target OS. Put the **riskiest** unknown (code editor,
sidecar process, OAuth redirect, large lists) in slice 2, not last, because it is the one
that can invalidate the plan.

Show the user the plan and wait for approval before writing app code.

## Phase 3: Pin the behaviour

Before porting a slice, have the **Dart** code write input/output fixtures to
`migration/fixtures/`, then make the Rust tests read the same files. The expected values
come from running the original, never from reading it, since your reading is what's being
tested. [references/parity-testing.md](references/parity-testing.md) has the harness for
both sides.

If the original can't run here, say so, mark the affected rows `ported` rather than
`verified`, and leave the export script ready for the user to run.

## Phase 4: Port, slice by slice

1. **Contract.** Write the command's input, output, events and error cases. Generate
   TypeScript types from the Rust types instead of typing them twice.
2. **Rust core.** Port the logic to a crate that doesn't depend on `tauri`, so it tests
   fast. Keep repository traits where Dart had abstract repositories. Read
   [references/dart-to-rust.md](references/dart-to-rust.md) first; it lists the
   differences that compile cleanly and give wrong answers.
3. **Fixtures pass.** On failure, fix the port, not the fixture.
4. **Shell.** Add thin `#[tauri::command]` wrappers, capabilities and CSP, per
   [references/tauri-shell.md](references/tauri-shell.md).
5. **UI.** Rebuild the screen against typed wrappers, never raw `invoke` in components,
   per [references/ui-rebuild.md](references/ui-rebuild.md). Include loading, empty, error
   and keyboard states.
6. **Compare.** Drive the same flow in both real apps. Browser-only checks and mocked IPC
   don't show that permissions, CSP or native calls work.
7. **Record.** Set rows to `verified` with evidence (a test name or what you observed) and
   update `STATE.md`.

Run after each slice, and fix failures before starting the next:

```bash
cargo fmt --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
npm run typecheck && npm test
python <skill-dir>/scripts/parity.py migration/PARITY.md
```

If the Flutter app gains a feature meanwhile, add it to `PARITY.md` the same day. Drift is
how long ports die. Suggest a feature freeze for the slice in progress.

If the repo has Rust skills or rules installed, apply them to the Rust code.

## Phase 5: Cutover

Follow [references/data-cutover.md](references/data-cutover.md): import user data, sign,
package, test upgrades from a real old profile, stage the rollout, keep the old installer
available.

Gate: `python <skill-dir>/scripts/parity.py migration/PARITY.md --gate cutover`

Passing means every row is verified or has an approved exception. Publishing, signing with
the user's keys and deleting the Flutter code each need an explicit yes. Suggest deleting
only after a release has held up in real use.

## State file

A port outlives any session. Keep `migration/STATE.md` short and current:

```markdown
Baseline commit: <sha>   Phase: 4   Slice: 3 of 9 (environments)
Last green: <sha> - cargo test 212, vitest 88
Next: wire secret masking, then compare in both apps
Open questions: <waiting on the user>
Known differences: <approved ones, with PARITY ids>
```

## Reporting

Report progress as verified rows out of total, name what wasn't checked (an OS you don't
have, a signing step, a live account), and give the next step. "Compiles" and "screen looks
right" aren't parity; don't present them as done.

An assessment answers, in order: should they do it, what carries over, what must be
rebuilt, the three biggest risks with `file:line`, and the suggested route. Give sizes from
the inventory, not invented week counts.
