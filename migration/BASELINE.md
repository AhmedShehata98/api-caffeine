# Baseline (Flutter v2.0)

Recorded 2026-12-19 on branch `feature/tauri-migration`, cut from `fc84ee7` (tag `v2.0`).

| Check | Result |
|---|---|
| `flutter analyze` | No issues |
| `flutter test` | 1137 passed, 67 skipped, 0 failed |
| Flutter / Dart | 3.47.9 / 3.13.7 |
| Release zip (GitHub v2.0) | Windows 18.2 MB, Linux 15.9 MB, macOS 26.5 MB |
| Windows release folder (local `build/`) | about 40 MB; may be stale, rebuild before comparing |

## Not yet measured (needs a release build and Supabase values)

- Cold start to first interactive frame
- Idle memory after sign-in
- Time and memory to open a 5 MB JSON response

These need `flutter build windows --release` with the user's `SUPABASE_URL` and `SUPABASE_ANON_KEY`. Measure the same way later for the Tauri build, on the same machine.

## Skipped tests

The 67 skipped tests are opt-in captures and integration tests that need a local Supabase stack. They are not part of the oracle until run once against `supabase start`.

## Tauri build, slice 1 (Windows 11, release, 2026-12-19)

First numbers for `tauri/` (shell, Settings, no Supabase yet). Not a fair comparison with Flutter until that build is measured the same way, and the Tauri app will grow as slices land.

| Measure | Tauri slice 1 | Flutter v2.0 |
|---|---|---|
| NSIS installer | 3.72 MiB | zip 18.2 MB (different format) |
| `api-caffeine.exe` | 5.9 MB (WebView2 is a system component, not included) | release folder about 40 MB |
| Window visible after launch | 1.6 s (this machine, WebView2 159) | not measured |
| Idle memory, 10 s after launch, app + 6 WebView2 processes | 169 MB private bytes (389 MB summed working set, which double counts shared pages) | not measured |

How measured: `Start-Process` on the release exe, poll for a main window handle, wait 10 s, sum the process tree. "Window visible" is when the window exists, not when the UI has painted. Fonts are the same TTF files Flutter bundles (Google Sans Flex alone is 3.9 MB); converting them to WOFF2 is a possible later saving.

## Tauri build, slice 9 (Windows 11, release `--no-bundle`, 2026-12-22)

All modules ported. Same machine and method as slice 1, run against a scratch `%APPDATA%` so the importer found no old profile and the real data was not touched. Signed out (login page).

| Measure | Tauri slice 9 | Slice 1 |
|---|---|---|
| `api-caffeine.exe` | 10.8 MB | 5.9 MB |
| Window visible after launch | 172 ms and 188 ms warm, 2.3 s on the first run after the build (cold file cache) | 1.6 s |
| Idle memory, 10 s after launch, app + 6 WebView2 processes | 155 MB private bytes | 169 MB |
| 5 MB JSON response, send to painted body | 171 ms (dev build, `requests-e2e.mjs`) | 0.3 s (spike) |

Flutter v2.0 is still not measured on this machine. A fair comparison needs `flutter build windows --release` with the Supabase values; the numbers above stand alone until then. The NSIS installer was not rebuilt.
