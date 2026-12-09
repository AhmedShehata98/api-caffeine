# API Caffeine — Pipelines UI/UX Specification

**Status:** Approved UX direction; detailed interaction specification proposed.  
**Related:** [PRD](PRD.md) · [Data model](DATA_MODEL.md) · [Implementation plan](IMPLEMENTATION_PLAN.md)

## 1. Design principles
Developer-first, keyboard-friendly, progressive disclosure, no-code by default, non-destructive request reuse, local-first execution. Optimize for building, connecting and debugging API requests rather than drawing workflows. Reuse existing visual tokens, components, navigation and request editor conventions. No redesign of unrelated screens.

## 2. Information architecture
Pipelines are project-level siblings of Collections, Environments and History (adapt to actual navigation). Users can create pipelines from the explorer, collection context menu or request context menu. The last action offers an existing pipeline or a new one. No cross-project picker in MVP.

## 3. Workspace layout
```text
┌──────────────────────────────────────────────────────────────────────┐
│ Checkout Flow   Saved       Environment: Development   [Run ▶]      │
├──────────────┬────────────────────────────┬──────────────────────────┤
│ Explorer     │ Steps                      │ Step inspector           │
│ Collections  │ 01 POST Login              │ Config | Inputs | Outputs│
│ Pipelines    │ 02 GET Products            │ Tests | Advanced         │
│  Checkout    │ 03 POST Create order       │ Request reference        │
│ Environments │ [+ Add step]               │ Headers / Query / Body   │
│              │                            │ Failure policy / timeout │
├──────────────┴────────────────────────────┴──────────────────────────┤
│ Execution console     Summary | Logs | Request | Response | Tests    │
└──────────────────────────────────────────────────────────────────────┘
```
Explorer and inspector resizable/collapsible where existing layout supports it. At narrow widths collapse explorer, use inspector as a drawer; preserve step list and run controls. Console is resizable and collapsible. Do not require horizontal scrolling for primary actions. Header displays pipeline title, save status, environment, run/stop and overflow actions.

## 4. Creation and management (FR-01–04)
- Empty state: “Connect your requests” with Create pipeline and a short example.
- Creation dialog: Blank pipeline or From collection; name defaults to Untitled pipeline; select requests with keyboard and explicit order preview; create and focus first editable element. Templates deferred.
- Explorer context menu: rename, duplicate, delete; deletion confirms name and explains original requests remain intact.
- Step picker: searchable project-wide request list grouped by collection, showing method, name and URL; recent choices optional. Enter adds highlighted request, Escape closes, focus returns to new step. Only HTTP request steps in MVP; tests are attached to steps, not standalone nodes.
- Step row: drag handle, order, method, name, endpoint, validation indicator, run status, duration and overflow menu. Drag reorder and keyboard move commands. Duplicate and disable available. Remove shows dependent steps before confirmation. Invalid dependencies remain visibly marked until repaired.

## 5. Inspector (FR-05–07, FR-10–11)
Selecting a step opens inspector without navigation. Keep same tabs across steps; preserve selection when possible.

| Tab | Contents |
|---|---|
| Config | Name, request reference, open original request, replace reference, inherited settings summary |
| Inputs | URL, headers, query, body override controls and variable mapping |
| Outputs | Available status/headers/body fields; latest run sample if present; schema-derived paths only if known |
| Tests | Existing schema-test configuration summary, link to source request, pipeline-specific assertions |
| Advanced | Timeout, read-only stop-on-failure policy in MVP |

Inherited rows are marked Inherited; local values marked Overridden. Reset restores inheritance, remove explicitly suppresses a supported field. Show actual effective request preview, with masked secrets. Never imply a local override edits the original request. Unsaved original request edits follow existing request editor save behavior; pipeline uses committed configuration. When a referenced request is missing, offer replace or remove and block run.

## 6. Data mapping flow (FR-06–07)
1. In an editable input choose Insert variable (also available via expression autocomplete).
2. Search environment variables or earlier enabled steps by name/method.
3. Choose field from JSON tree or enter a path manually if no sample exists. Distinguish sampled fields from schema-defined fields; never invent response properties.
4. Show type, masked sample, friendly source label and canonical expression. For textual headers support prefix/suffix such as `Bearer `.
5. Apply and display binding chip; click to edit or reveal expression. Clear removes binding only; undo via existing editor mechanisms if available.

Example: `{{steps.s_login.response.body.accessToken}}`. UI displays Login → response.body.accessToken, stores stable step ID. Whole-value JSON binding preserves type; string interpolation does not. Preview must say “Available after execution” when data is absent. A missing sample is not itself a preflight error; invalid source/path grammar is. Forward or disabled sources are unavailable in picker and marked invalid if introduced through editing. Missing actual runtime path fails with a link to the binding and source step. Mask sensitive previews by default.

## 7. Validation and execution (FR-07–16)
Run header: environment selector, Run pipeline, Stop when running. Disable run for empty/all-disabled or invalid definition; show issue count and expandable preflight list with links to affected controls. No hidden automatic execution. Warn before production execution when environment sensitivity is known; explain mutations may affect real data. Do not show a false guarantee of rollback.

Execution snapshot freezes current committed definition, references and environment values. Edits during run are allowed if persistence supports them; show “Changes apply to next run”. Otherwise lock definition editing explicitly. Run button must not silently execute an older unsaved definition; flush pending save or explain failure.

| State | Presentation |
|---|---|
| Idle/pending | Neutral circle and label |
| Running | Spinner, current step highlight, elapsed time |
| Passed | Check icon, status text and duration |
| Failed | Error icon, failure category, inspect action |
| Skipped | Neutral minus, reason (previous step failed/cancelled) |
| Disabled | Muted row with explicit Disabled label |
| Cancelled | Stop icon, cancellation label; no rollback promise |

Console auto-opens on first failure unless user has explicitly collapsed it during run; show summary, timeline and selected step details. Keep selection stable; follow execution only when user opts in or has not selected a different step. Display passed/failed/skipped/disabled counts and elapsed time. On failure surface first actionable reason, then redacted resolved request, response preview, tests and binding source. Distinguish transport, HTTP status, schema, assertion and missing binding failures. Truncated payloads show explicit indicator; no fake data. Latest run is session-only in MVP; clear label, no implied durable history.

## 8. Saving and error recovery
Auto-save with brief debounce; Saving / Saved / Save failed indicator. Retry action for save failure, navigation guard where edits could be lost. Run uses successfully committed revision. Use inline field validation for local errors; toast for transient operations; persistent banner for blocking failures. Preserve draft and selected step on recoverable errors.

## 9. Keyboard and accessibility
Proposed shortcuts (audit existing bindings first): Ctrl/Cmd+Enter run; Ctrl/Cmd+K step picker only if not conflicting with global command palette; Alt+Up/Down move focused step; Escape close popup/drawer; Ctrl/Cmd+S flush save. Never intercept typing in fields inappropriately. All drag actions have keyboard equivalent. Visible focus, logical tab order, accessible names, non-color status cues, sufficient contrast, reduced-motion behavior and screen-reader announcements for completion/failure; avoid announcing every log line.

## 10. Future UX (not MVP)
V1.1: durable history, run selected/until/from here with context checks, explicit retry and mutation confirmation, compare runs. V1.2: nested conditional/loop blocks, delays, transforms and failure policies. V2: optional canvas derived from the same canonical definition, parallel/merge, sub-pipelines and breakpoints. V3: scheduling, CLI/CI and import/export. Do not expose inactive placeholders as functional controls.

## 11. UX acceptance walkthroughs
- New developer creates Login → Profile pipeline, binds token without typing syntax, runs and sees success.
- Developer fixes missing product ID using diagnostic link and visual picker.
- Reorder source after consumer: immediate validation; restore order clears issue.
- Delete original request: broken reference state, replace without losing compatible overrides; review incompatibilities.
- Timeout/cancel: clear terminal state; remaining steps do not start.
- Keyboard-only user creates, reorders, configures and runs a pipeline.
- Secret-bearing response: masked diagnostics and no raw secret persistence.

## 12. Design validation needed
No current app screenshots or component inventory were inspected. Wireframe is conceptual; match actual typography, spacing, navigation, platform shortcuts and accessibility APIs before implementation. Test with developers using the PRD usability targets.
