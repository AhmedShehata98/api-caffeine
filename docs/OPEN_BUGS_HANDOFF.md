# Open bugs hand-off

2026-12-23. Covers the Tauri app (`src/`, `src-tauri/`). Bugs 1 to 12 of the first list are fixed; the ones that
copied the Flutter app are marked **Fixed** in [migration/BUGS.md](../migration/BUGS.md), which "B" numbers refer
to. One bug is still open.

| # | Bug | Severity | Certainty |
| --- | --- | --- | --- |
| 13 | A crash of the app leaves MCP servers running on macOS and Linux | Medium | Seen in a Linux container on 2026-12-22 |

## MCP Lab

### 13. A crash of the app leaves MCP servers running on macOS and Linux

- **Happens:** only when the app is killed. A normal close ends them, and on Windows they always end.
- **Fix:** needs a watchdog; none is built. See "CI findings" in [STATE.md](../migration/STATE.md).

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
4. A "B" bug copies the Flutter app on purpose, so fixing it needs the maintainer's yes. Then update its row in `migration/BUGS.md`. The fixture exporters are in `flutter/`, which exists only
   on the maintainer's machine, so record a deliberate difference in the Rust test instead of regenerating.
5. Remove the bug from this file in the same commit. Delete the file when it is empty.
