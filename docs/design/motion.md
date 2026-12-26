# Desktop motion

## Tauri app

Pages and dialogs use React's `<ViewTransition>`. The curves and class rules are in `src/styles/material.css`.

| Interaction | Material pattern | Behaviour |
| --- | --- | --- |
| Another rail section | Top level, plus direction | The new page travels 56 px along the rail's direction on the default spatial spring, 400 ms. The old one leaves first, in 150 ms, and the fades overlap |
| Collections sidebar | Enter and exit | Slides out from the rail, and back under it |
| Rail indicator | None published | The pill travels to the new item on springs. Its front edge uses the fast spring, so it stretches on the way |
| Welcome, collection, request | Forward and backward | The same movement sideways, 72 px |
| Request tabs, collection to collection | None | Instant |
| Dialog opens | Enter | Expands downwards over 300 ms with the expressive default spatial curve; fades in over 100 ms |
| Dialog closes | Exit | Collapses upwards and fades, 150 ms, emphasized accelerate |

`--ease-spring` and `--ease-spring-fast` are Compose's expressive default and fast spatial springs, sampled over
400 ms, so always give them that duration. Material's own top-level transition only fades; moving in the rail's
direction is our addition. The distances, the fade overlap and the shorter dialog time (its spring is 500 ms) are
ours too: React plays one transition at a time, and a dialog cannot be clicked while it opens.

- `<ViewTransition>` only animates a React Transition. The router and zustand commit synchronously, so
  `useShownPage` holds the previous page and `useDialogValue` defers what mounts a dialog.
- A new navigation skips the animation that is still running, so quick clicks do not queue.
- The router's own `viewTransition` option must stay off; two transitions would cancel each other.
- A page can stay on show for a moment after the router has left it, so it must not rely on route params being there.
- Without View Transitions in the webview, everything switches instantly.

The rest of this file is about the Flutter app.

## Where to use motion

Use `AppMotion` from the core UI theme for timings, accessibility and Material styles. Both themes have reduced variants. The app follows either of Flutter’s disable-animations and accessible-navigation signals. Keep controls operable throughout transitions. Native window operations and shutdown remain OS and application lifecycle responsibilities.

| Interaction | Behavior |
| --- | --- |
| Rail, active tab, handle and button feedback | 120 ms. Preserve the existing hit targets. |
| Route change | Incoming page translates up to 8 logical pixels over 240 ms. Pop takes 140 ms. The shell remains in place. |
| Workspace and collection loading | Static, labeled skeletons. Reveal only small messages, headings or status chips. |
| Sidebar and collection groups | Reversible 240 or 180 ms expansion, 140 ms collapse. Exclude collapsing children from focus, pointer input and semantics. Filtering and groups above 100 requests skip height interpolation. |
| Editor and inspector tabs | Keep the controller, current tab and listeners. Resolve the 180 ms duration on selection. |
| Open request tabs | Animate a single insertion or removal by tab ID. Clear immediately on bulk replacement or when the last tab closes. |
| Request lifecycle | Show Cancel and sending text immediately. Defer the progress indicator by 150 ms. Keep the editor and payload outside lightweight reveals. |
| Split pane | Drag and arrow movement stay direct. Reset animates for 180 ms and yields to new input. |
| Dialogs and snackbars | Use the shared Material styles. Preserve modal policies, notification queues and actions. |
| Menus | Flutter owns MenuAnchor timing. Keep the pipeline result selector immediate. |
| Pipeline and MCP | Animate changes to status labels or icons. Keep live streams and reorder behavior independent of these transitions. |

Keep editable environment rows immediate while identity is positional. No shared-element flights are needed for the persistent shell. Reuse keyed `MotionReveal` for lightweight replacements so obsolete controls are removed immediately.

## Reproduce the measurements

Use Flutter 3.47.9 in profile mode. The fixtures run offline, print JSON and exit. Run each built executable in five fresh processes, keeping the desktop size and rendering backend fixed. Compare medians across runs. Allow each process to finish before starting another.

```powershell
cd flutter
flutter build windows --profile --no-pub -t tool/pipeline_console_profile.dart
$env:PIPELINE_PROFILE_SETTLED = '1'
$env:PIPELINE_PROFILE_SCROLL = '1'
$env:PIPELINE_PROFILE_MENU = '1'
foreach ($run in 1..5) { & .\build\windows\x64\runner\Profile\api-caffeine.exe | Out-Host }
Remove-Item Env:PIPELINE_PROFILE_SETTLED, Env:PIPELINE_PROFILE_SCROLL, Env:PIPELINE_PROFILE_MENU
flutter build windows --profile --no-pub -t tool/motion_profile.dart
foreach ($run in 1..5) { & .\build\windows\x64\runner\Profile\api-caffeine.exe | Out-Host }
```

Set `MOTION_PROFILE_REDUCED=1` for an immediate-transition control. Rebuild the normal app target after profiling. For interactive tracing, run the configured desktop app in profile mode and record in DevTools Performance while switching sections, interrupting pane resets, typing in a large response search and opening menus. Inspect UI and raster stages separately. Check retained editors and controllers after repeated cycles in Memory.

## Windows results

Flutter FrameTiming, Impeller OpenGL, five processes per variant. Values below are medians of per-process p95 times in milliseconds. The pipeline fixture includes the timing delivery wait and other frames during the sample. A total span includes scheduling and pipeline latency, so a long span alone does not identify a slow build or raster stage.

| Pipeline fixture | Baseline UI / raster | Final UI / raster | Total spans above 16.67 ms before / after |
| --- | ---: | ---: | ---: |
| Console update | 1.26 / 1.67 | 1.29 / 1.75 | 0 of 505 / 0 of 505 |
| Preview scroll | 0.45 / 2.30 | 0.40 / 2.31 | 2 of 445 / 2 of 440 |
| Result menu | 0.36 / 1.81 | 0.43 / 3.73 | 0 of 229 / 0 of 232 |

Enabling the SDK’s 500 ms menu entrance increased the sampled frame count to 591, with a median p95 raster time of 2.53 ms. The selector was returned to immediate opening. Raster variability persisted and the final menu p95 exceeded the proposed regression tolerance. The median first menu frame span fell from 10.29 to 7.89 ms. The first scroll into a selectable preview remains a known outlier. These runs do not establish a general performance improvement.

### Large editor stress test

The offline motion fixture toggles a 280 px sidebar with 1,000 lazy rows ten times, then pushes and pops a response route five times. Both pages use the real response viewer with a synthetic 1 MiB text body. The comparison is between two motion designs. Each row combines five processes. A stage miss means either the UI or raster time exceeded the stated budget.

| Variant | Median p95 UI / raster (ms) | Frames | Stage misses at 60 Hz | Stage misses at 120 Hz |
| --- | ---: | ---: | ---: | ---: |
| Sidebar, initial runs | 1.95 / 3.16 | 1,437 | 5 | 10 |
| Sidebar, repeat runs | 1.90 / 2.98 | 1,458 | 0 | 0 |
| Routes, full-duration fade | 0.95 / 5.84 | 1,872 | 18 | 46 |
| Routes, fade during first half of movement | 0.74 / 5.09 | 1,948 | 3 | 31 |

Retain the shorter fade. The unchanged sidebar shows some run-to-run variability. The final route sample meets the 99% stage target at 60 Hz and misses it at 120 Hz. These are timing thresholds applied to Windows samples. They do not certify physical refresh rates, input latency or macOS and Linux behavior.

### Remaining verification

- Record interactive DevTools traces for menu raster variability and the slowest route frames, including heap retention after repeated navigation.
- Verify OS preference propagation, screen readers, keyboard focus and physical high-refresh displays on Windows, macOS and Linux. Native macOS and Linux builds still require their respective hosts.
- Exercise authenticated workspaces, real request payloads, pipeline drafts and MCP sessions separately from these offline samples.
