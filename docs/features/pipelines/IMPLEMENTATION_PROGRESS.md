# Pipelines implementation progress

See the [pipeline guide](README.md) for a two-request walkthrough, recovery
options and keyboard shortcuts.

## 1. Definition and persistence

- [x] Add workspace-scoped storage, RLS, revision checks, and production environment metadata.
- [x] Verify pipeline RLS for members, cross-organization access, revocation, anonymous access, and workspace deletion.
- [x] Add pipeline and step duplication with stable reference rewriting.
- [x] Add step editing operations and a serialized autosave controller.
- [x] Keep draft saves retryable after unexpected repository exceptions and stop queued saves after controller disposal.
- [x] Autosave direct step actions with a retained session draft, save status, retry/discard, and a run lock until committed.
- [x] Route step editor submissions through the same serialized draft saver while retaining dialog inputs on failure.
- [x] Add validated assertion creation, updates, and removal in the step editor service.
- [x] Add pipeline navigation, blank creation, renaming, duplication, and deletion.
- [x] Preserve pipeline rename drafts on validation or save failure and reject saves after workspace changes.
- [x] Add a searchable saved-request picker and append steps with workspace access checks.
- [x] Preserve the selected request and search after a failed step save, with retry and in-flight dismissal protection.
- [x] Add validated step renaming.
- [x] Add a validated per-step timeout with a default option.
- [x] Preserve step name and timeout drafts on validation or save failure, with retry and in-flight dismissal protection.
- [x] Edit the step name, enabled state and timeout in the inspector through the existing save and recovery flow. Offer removal when the saved request is missing.
- [x] Verify workspace ownership at the collection creation, sidebar request launch, step add, and step replacement entry points. Widget regressions cover cross-workspace launches and changes to access while a chooser is open.
- [x] Scope execution snapshots to verified workspace collections and reject requests moved out of the workspace while the picker is open.

## 2. Preflight and request preparation

- [x] Parse bindings and resolve typed values without evaluating response data as expressions.
- [x] Validate override structure, assertion operands, dependencies, and inherited environment inputs.
- [x] Apply URL, header, query, and body overrides to prepared requests.
- [x] Validate header override names, binding syntax, and sensitive-header references before saving.
- [x] Add validated, case-sensitive query override operations and sensitive query tracking.
- [x] Validate URL overrides, variable syntax, and recognized literal credentials before saving.
- [x] Prevent replaced or removed bodies from inheriting automatically generated content types.
- [x] Compile JSON body templates with typed whole-value bindings and reject literal values in recognized sensitive fields.
- [x] Reject form-encoded body replacement during preflight.
- [x] Check literal and environment-resolved URL overrides with the request URL parser before dispatch. Leave URLs that require earlier responses for runtime validation.
- [ ] Verify changes to saved request access and environment selection between the live check and dispatch across desktop platforms.
- [x] Validate inherited destinations with the request engine's URL parser and link invalid URLs to the affected inspector section.

## 3. Sequential execution

- [x] Add bounded HTTP response handling and a headless sequential runner.
- [x] Add cancellation, timeouts, assertions, schema checks, and output retention limits.
- [x] Connect committed snapshots and per-step access checks to workspace repositories.
- [x] Verify a two-request token-binding flow through local HTTP.
- [x] Verify URL and query overrides, repeated-parameter replacement, and secret redaction through local HTTP.
- [x] Verify typed JSON body bindings and secret redaction through local HTTP.
- [x] Track session run and step state, cancellation, and account/workspace cleanup.
- [x] Connect execution to committed definitions, environment selection, and production confirmation in the UI.
- [ ] Verify cancellation, timeout, resource limits, and authorization against all supported desktop platforms.
- [x] Verify on Windows that a streamed HTTP response exceeding the 32 MiB budget fails with a resource-limit result and prevents the next request.
- [x] Verify over local HTTP on Windows that a timeout or cancellation prevents the next request.
- [x] Verify over local HTTP on Windows that denial by the per-step authorization callback prevents the next request from reaching the server.

## 4. Diagnostics and secret handling

- [x] Keep raw runtime outputs out of published runner results.
- [x] Track secret sensitivity through bindings and persist sensitive response paths.
- [x] Propagate detected response secrets to later request and response diagnostics, including escaped JSON values.
- [x] Add editor controls for marking sensitive response paths and hide marked status codes.
- [x] Build bounded response previews that redact known secrets and marked paths.
- [x] Publish bounded assertion outcomes and safe status expectations without raw JSON values.
- [x] Show bounded JSON scalar actual values from complete redacted previews, and expected values for passing equality checks.
- [x] Redact and show bounded scalar expectations for failed JSON assertions when a complete response is available.
- [x] Show bounded object and array assertion values with nested secrets redacted.
- [x] Publish request method, protected destination, header count, and body presence, including transport failures.
- [x] Show bounded, protected header and query names while keeping values hidden.
- [x] Show bounded JSON request-body previews with known secrets and recognized sensitive fields redacted.
- [x] Treat saved JSON and form secrets as sensitive inputs, preventing echoed values from leaking through diagnostics.
- [x] Classify body formats and identify invalid JSON and repeated query parameters without exposing request values. Suppress these details for sensitive inputs.

## 5. Desktop interface and release verification

- [x] Add step reorder, enable/disable, duplication, and dependency-aware removal controls.
- [x] Add drag handles for step reordering, retaining keyboard controls and the saved order after a failed save.
- [x] Show request method, protected destination, and per-step preflight issue markers in the step list.
- [x] Show saved request details, timeout, and missing-request state in a step inspector.
- [x] Show inherited schema settings and the live default timeout in the step inspector.
- [x] Summarize saved authentication, body type, and enabled header count without showing values.
- [x] Protect saved URL credentials, paths, and query values in the inspector and request picker.
- [x] Replace a step's saved request after workspace access and revision checks.
- [x] Exercise step inspector layout at 1024 × 640 and 900 × 640 in both themes.
- [x] Explain Content-Type defaults, saved headers, dynamic keys, and local header overrides alongside authentication in the inspector.
- [x] Inspect step outputs and copy status, headers, text, or JSON expressions. Browse schema and masked sample paths without copying runtime values.
- [x] Organize the inspector into Config, Inputs, Outputs, Tests and Advanced. Keep the active tab across steps and support Ctrl+Page Up and Ctrl+Page Down.
- [x] Route preflight issues to the appropriate tab, scroll to the section and focus its first available control. Exercise tab navigation at compact widths in both themes.
- [x] Add header override editing, suppression, reset, and save-failure recovery.
- [x] Add query override editing, suppression, reset, and variable insertion.
- [x] Add URL override editing, reset, variable insertion, and save-failure recovery.
- [x] Add JSON and raw body overrides, typed variable insertion, removal, reset, and save-failure recovery.
- [x] Reject saving a body draft if its saved request or body type changed.
- [x] Insert selected environment variables and earlier enabled step references into header values.
- [x] Validate manually entered response paths and preserve the header draft when the picker is cancelled.
- [x] Search available environment variables and earlier step names in the picker.
- [x] Select nested, schema-defined JSON response paths from earlier steps, with manual entry retained for other paths.
- [x] Select paths from complete redacted previews of the latest run, with sample values masked and scoped to the current pipeline.
- [x] Browse schema and masked sample paths in a searchable, collapsible tree and preview the step expression before insertion.
- [x] Add editable binding chips, clear individual expressions, and suggest environment keys and earlier enabled steps when typing `{{` in URL, query, header, raw and JSON overrides.
- [x] Add status and JSON-path assertion editing, validation, removal, and save-failure recovery.
- [x] Add sensitive response path controls with validation and save-failure recovery.
- [x] Show preflight issues and open affected steps from the issue list.
- [x] Disable run while preflight is loading, unavailable, or invalid; show the live issue count and recheck when environment or saved requests change.
- [x] Test preflight selection and the check dialog at minimum desktop width in both themes.
- [x] Navigate preflight request, timeout, assertion, and override issues to their inspector sections.
- [x] Connect inherited-request environment issues to the corresponding inspector sections.
- [x] Resolve bracketed environment keys by exact name in preflight, preview and execution. Identify missing nested variables and device secrets at the affected override.
- [x] Verify loading, failure and retry for saved requests and selected environments. A failed check disables Run until the editor reloads successfully.
- [x] Verify that preflight updates when the selected environment has a disabled variable, a circular reference, or a required secret missing on the device.
- [x] Use the selected environment and require confirmation for production runs.
- [x] Connect run/stop controls, editing lock, and live step status.
- [x] Add a collapsible session console with step status, failure categories, and redacted response previews.
- [x] Bound console text and test truncation at the minimum desktop size in both themes.
- [x] Preserve a user's console collapse choice when navigating away during a run.
- [x] Link console step results to the step inspector.
- [x] Show assertion outcomes and safe status expectations in the console.
- [x] Show schema-test status and incomplete checks without exposing schema source or issue values.
- [x] Show protected request metadata in the console.
- [x] Show the latest protected prepared request in the step inspector, including after transport failure.
- [x] Preview the prepared request before execution when environment inputs are available; keep runtime-only bindings unavailable and do not send requests.
- [x] Show protected body format, malformed JSON and repeated query diagnostics in the console, request preview and inspector.
- [x] Add Enter-to-select for the first matching request in the picker.
- [x] Navigate and select matching requests with arrow keys and Enter; Escape dismisses the picker.
- [x] Group the request picker by collection and search collection names.
- [x] Create from a collection with request selection, ordered preview, fresh access checks, and save-failure recovery.
- [x] Focus the newly added step, including when the step list must scroll.
- [x] Reorder focused steps with Alt+Up and Alt+Down while retaining focus.
- [x] Run with Ctrl+Enter when preflight passes, without starting a second run or interrupting text editing.
- [x] Flush a pending step draft with Ctrl+S outside text editors.
- [x] Open preselected collection-based creation from the collection context menu.
- [x] Add request context-menu entry for new or existing pipelines, with workspace, request, and revision checks.
- [x] Keep drafts across ordinary route changes and mark unsaved pipelines in the list.
- [x] Guard desktop close, sign-out and explicit account switches. Offer retry, stay or discard for pending autosaves and keep open editors from being lost on close.
- [x] Add Insert to open the request picker and F2 and Delete for focused step actions. Removal still requires confirmation.
- [ ] Exercise native window close during editing and failed saves on Windows, macOS and Linux. The coordinator and recovery dialog are covered by automated tests.
- [x] Make override resets and assertion removal retryable through the shared autosave draft.
- [x] Close the step inspector with Escape and verify dismissal in both themes.
- [ ] Verify dark and light themes, accessibility, and the 1024 × 640 layout against the Stitch references.
- [x] Verify minimum-size and large-text layouts for the inspector and console in both themes through widget tests.
- [x] Verify inspector tab names and selected state, the console step selector label, and field expansion states in Flutter’s semantics tree.
- [x] Test response field search with Enter for zero, one, and multiple matches in both themes.
- [x] Verify that **Add header override** stays visible and clickable with a failed run open at 1024 × 640 and 130% text scaling in both themes.
- [x] Add repeatable Windows test-runner benchmarks for 100-step reorder and preflight plus bounded JSON previews from 8 KiB to 1 MiB.
- [x] Run the full Flutter suite, static analysis, and local pipeline database policy tests.
- [x] Measure 100-step reordering, preflight and list rendering in Windows profile mode.
- [x] Locate the longest Windows frames and measure build, raster and scheduling delays separately.
- [ ] Repeat the editor and console profiles on macOS and Linux.
- [x] Compare the first Windows console update at launch and after the initial frame has rendered.
- [x] Measure native Windows console rendering in profile mode. The fixture produced 101 frames with a 13.32 ms p95 total frame span and a 49.71 ms maximum.

The native console benchmark renders the production execution console with 100
synthetic step updates and a bounded preview. Run it on a desktop target with
`flutter run -d windows --profile -t tool/pipeline_console_profile.dart` (replace
`windows` with the host platform). It reports frame count, p95 build time, p95
raster time, and p95 and maximum total frame span in microseconds. A second
Windows run captured 101 frames with p95 build at 2.69 ms, raster at 1.94 ms,
and total span at 5.82 ms. The maximum span was 59.26 ms.

Run the native editor benchmark with
`flutter run -d windows --profile -t tool/pipeline_editor_profile.dart`.
It moves an independent step between the first and last positions 100 times
in a 100-step pipeline with 98 downstream bindings. Each edit validates the
new order and references, then renders the production step list. Edit time
includes reordering, decoding, preflight and notifying listeners. Frame
timings are reported separately. The fixture excludes pointer input, the
inspector, network requests and autosave.

| Windows run | Frames | p95 edit | Max edit | p95 build | p95 raster | p95 frame span | Max frame span |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Editor 1 | 100 | 2.39 ms | 3.17 ms | 5.77 ms | 2.12 ms | 9.34 ms | 98.83 ms |
| Editor 2 | 100 | 3.04 ms | 4.98 ms | 6.51 ms | 2.75 ms | 10.08 ms | 67.96 ms |
| Console 1 | 101 | — | — | 2.08 ms | 1.42 ms | 5.13 ms | 88.32 ms |
| Console 2 | 101 | — | — | 2.30 ms | 1.42 ms | 5.15 ms | 49.86 ms |

Both fixtures accept `--dart-define=PIPELINE_PROFILE_OUTPUT=<absolute-path>`
to save JSON timings in microseconds and `--dart-define=PIPELINE_PROFILE_LIGHT=true`
to use the light theme. Run each fixture separately on an idle machine.
## Windows frame investigation

The fixtures start work immediately after the initial Flutter build. The
report uses engine frame numbers to exclude startup frames even if their
timings arrive later. It includes the first update in all update metrics.
`startupPeak` is optional and was absent from all four captures below.
`over60HzBudget` counts spans over 1/60 second. It does not count dropped frames.

| Run | First update | Vsync to build | Build | Raster | Slowest later update | Over 16.67 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Editor 1 | 77.04 ms | 54.75 ms | 4.08 ms | 18.09 ms | 17.11 ms | 2/100 |
| Editor 2 | 52.04 ms | 28.17 ms | 3.78 ms | 20.03 ms | 19.70 ms | 2/100 |
| Console 1 | 112.97 ms | 64.28 ms | 31.03 ms | 17.58 ms | 17.67 ms | 2/101 |
| Console 2 | 47.58 ms | 11.68 ms | 19.99 ms | 15.85 ms | 14.35 ms | 1/101 |

In each capture, engine frame 2 was the first and slowest update. Frame 3
was the slowest remaining update, with 8.56–13.55 ms between build completion
and raster start. Every subsequent frame stayed within the 60 Hz budget.
Reorder and preflight took at most 3.90 ms. The console's first build alone
exceeded the budget in both runs. These immediate runs include launch overhead.

## Console startup comparison

Set the process environment variable `PIPELINE_PROFILE_SETTLED=1` to wait
for Flutter to rasterize its first frame and then idle for two seconds
before starting the workload. Leave it unset to start immediately after
the initial build. The JSON report records the mode in `startMode`.
The initial console stays collapsed until the first synthetic failure.

Each Windows profile build ran in four fresh processes. The first and last
runs started immediately and the middle two waited for startup. Each run measured 101 frames.
The first update includes the cost of expanding the console and showing
the first failure with a 16,000-character preview.

| Selector | Start | First update (ms) | First build (ms) | p95 frame span (ms) | Frames over 1/60 s |
| --- | --- | --- | --- | --- | --- |
| Original | Immediate | 78.76, 58.45 | 21.40, 22.92 | 5.83, 6.15 | 2, 2 |
| Original | Settled | 25.31, 30.62 | 20.82, 25.73 | 5.32, 5.14 | 1, 1 |
| On demand | Immediate | 240.12, 138.15 | 33.22, 46.93 | 12.11, 14.93 | 2, 4 |
| On demand | Settled | 24.34, 26.23 | 18.11, 23.21 | 11.41, 8.15 | 2, 1 |

The closed selector now renders only the selected step. Opening the menu
builds the choices. The benchmark measures the closed selector during a
run and excludes opening the menu. Startup raster time in the settled
captures changed from 17–18 ms to 45–46 ms across the two builds, so the
table alone cannot isolate the effect of changing the selector.

A second comparison used a single temporary Windows profile binary. All
four processes waited for startup. The original selector ran first and
last. Its first builds took 33.96 and 43.31 ms. The on-demand selector
took 22.04 and 31.78 ms. The average first build fell from 38.63 to
26.91 ms in this sample. Both versions exceeded 16.67 ms. The sample is
small and raster times varied widely, including a 119.47 ms raster spike
in the final original run.

- [x] Profile the expanded console with and without response previews and
  measure opening the result menu with 100 steps.
- [x] Build result choices on demand and verify keyboard navigation through a 100-step menu.
- [x] Measure scrolling a long preview into view on Windows.
- [ ] Reduce the first scroll frame cost while preserving text selection and safe truncation.

## Response preview and menu timings

Run the console profile with `PIPELINE_PROFILE_SETTLED=1` and
`PIPELINE_PROFILE_MENU=1` in the process environment. After the synthetic
run completes, the fixture opens the step selector programmatically. The
JSON report records those frames separately under `menu`. The measurement
includes the opening animation and excludes input latency and selection.
Set `PIPELINE_PROFILE_NO_PREVIEW=1` to omit the response preview. Each
build used four fresh processes, omitting previews on runs one and four.

The results list skips offscreen layout for previews of 4,096 UTF-16 code
units or more. The visible preview still supports text selection and the
16,000-unit limit. Selecting a different step starts at its status.

| Windows fixture | First build with preview (ms) | First build without preview (ms) | Menu first frame across all runs (ms) |
| --- | --- | --- | --- |
| Default scroll cache | 29.67, 28.16 | 10.42, 8.25 | 15.67–51.56 |
| Deferred offscreen preview | 5.63, 6.71 | 5.77, 5.17 | 15.58–17.66 |

The average first-build difference between runs with and without previews
fell from 19.58 ms to 0.70 ms. The no-preview baseline also changed between
builds, so absolute times depend on machine load. The updated console's
first frames with previews took 10.54 and 12.34 ms including rasterization.
Two of four menu openings exceeded the 16.67 ms frame budget. These captures
do not measure the cost of scrolling the preview into view.

## Result menu and preview scrolling

The result selector now opens a six-row menu backed by a lazy list. A
widget test opens it at step 90, uses Down to reach step 100, selects
with Enter, then reopens it and cancels a change with Escape.

Set `PIPELINE_PROFILE_SETTLED=1`, `PIPELINE_PROFILE_SCROLL=1` and
`PIPELINE_PROFILE_MENU=1` together for the Windows console profile. Keep
previews enabled. The fixture advances the detail list by 16 logical
pixels per frame for 40 updates, checks that the selectable preview is
mounted, returns to the top and opens the menu. Each measurement includes
any frames during the two-second wait for Flutter's timing batches.

| Windows run | First menu frame | Peak menu frame | First scroll frame | Peak later scroll frame |
| --- | ---: | ---: | ---: | ---: |
| 1 | 9.33 ms | 9.33 ms | 22.10 ms | 13.65 ms |
| 2 | 9.82 ms | 13.82 ms | 24.29 ms | 13.23 ms |

All captured menu frames stayed under 16.67 ms in these two runs.
The first scroll frame exceeded that budget in both runs, with 20.14
and 22.13 ms spent building the first visible preview. These synthetic
updates exclude mouse wheel and trackpad input latency.
