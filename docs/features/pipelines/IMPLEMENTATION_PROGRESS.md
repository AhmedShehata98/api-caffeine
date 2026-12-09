# Pipelines implementation progress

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
- [ ] Add step configuration and save recovery to the UI.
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
- [ ] Complete preflight integration with the editor and validate all saved-request and environment states.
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
- [ ] Add richer redacted request diagnostics.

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
- [ ] Complete step inspector configuration and inherited settings details.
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
- [ ] Add richer visual response mapping controls.
- [x] Add status and JSON-path assertion editing, validation, removal, and save-failure recovery.
- [x] Add sensitive response path controls with validation and save-failure recovery.
- [x] Show preflight issues and open affected steps from the issue list.
- [x] Disable run while preflight is loading, unavailable, or invalid; show the live issue count and recheck when environment or saved requests change.
- [x] Test preflight selection and the check dialog at minimum desktop width in both themes.
- [x] Navigate preflight request, timeout, assertion, and override issues to their inspector sections.
- [x] Connect inherited-request environment issues to the corresponding inspector sections.
- [ ] Verify all environment states.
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
- [ ] Add richer redacted request diagnostics to the console.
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
- [ ] Complete save-failure recovery, navigation guards, and keyboard alternatives.
- [x] Make override resets and assertion removal retryable through the shared autosave draft.
- [x] Close the step inspector with Escape and verify dismissal in both themes.
- [ ] Verify dark and light themes, accessibility, and the 1024 × 640 layout against the Stitch references.
- [x] Verify minimum-size and large-text layouts for the inspector and console in both themes through widget tests.
- [x] Add repeatable Windows test-runner benchmarks for 100-step reorder and preflight plus bounded JSON previews from 8 KiB to 1 MiB.
- [x] Run the full Flutter suite, static analysis, and local pipeline database policy tests.
- [ ] Run desktop profile benchmarks for UI responsiveness.
- [x] Measure native Windows console rendering in profile mode. The fixture produced 101 frames with a 13.32 ms p95 total frame span and a 49.71 ms maximum.

The native console benchmark renders the production execution console with 100
synthetic step updates and a bounded preview. Run it on a desktop target with
`flutter run -d windows --profile -t tool/pipeline_console_profile.dart` (replace
`windows` with the host platform). It reports frame count, p95 build time, p95
raster time, and p95 and maximum total frame span in microseconds. A second
Windows run captured 101 frames with p95 build at 2.69 ms, raster at 1.94 ms,
and total span at 5.82 ms. The maximum span was 59.26 ms.
The existing widget and service benchmarks cover
editor behavior and processing costs separately.
