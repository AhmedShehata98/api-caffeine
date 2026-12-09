# API Caffeine — Pipelines PRD

**Status:** UX direction approved; technical details proposed pending repository review.  
**Scope:** New feature in the existing desktop API client.  
**Related:** [Data model](DATA_MODEL.md) · [UX specification](UI_UX_SPEC.md) · [Implementation plan](IMPLEMENTATION_PLAN.md)

## 1. Problem and objective
Developers repeatedly send dependent HTTP requests, manually copy response values, and struggle to reproduce failures across business flows. Pipelines should make these flows repeatable, inspectable and easy to assemble without turning API Caffeine into a general-purpose automation platform.

Primary persona: API developer testing authentication, CRUD and multi-step business flows. Secondary persona: QA engineer validating API integration behavior.

## 2. Goals and non-goals
- Build a pipeline from existing project requests with minimal friction.
- Pass typed data between steps without requiring scripts.
- Reuse existing HTTP execution and schema-testing capabilities.
- Diagnose failures using resolved inputs and responses, without leaking secrets.
- Preserve original requests and execute locally.

MVP excludes visual canvas, arbitrary scripts, loops, branches, parallel execution, scheduling, CLI, remote execution, automatic retries and partial reruns. Do not introduce a generic workflow framework prematurely.

## 3. Functional requirements
| ID | Requirement | Acceptance criteria |
|---|---|---|
| FR-01 | Project-level pipeline CRUD | Create, rename, duplicate and delete a pipeline in its project; deletion requires confirmation and does not delete requests. |
| FR-02 | Create blank or from collection | Select existing requests and preserve selected order; collection changes do not silently change membership. |
| FR-03 | Add existing request | Add from searchable project-wide picker or request context menu; same request may appear multiple times with unique step identity. |
| FR-04 | Step management | Reorder, rename, duplicate, disable and remove steps; show dependencies affected by edits. |
| FR-05 | Request references and overrides | Inherit original request configuration and override supported URL, headers, query and body fields locally; original is unchanged. |
| FR-06 | Data mapping | Select earlier enabled step output or environment variable via picker or expression; preserve native JSON types for whole-value bindings. |
| FR-07 | Preflight validation | Block invalid references, missing requests, invalid expressions, forward dependencies and missing required environment inputs; show actionable errors. |
| FR-08 | Environment selection | Choose existing environment before run; snapshot effective configuration; warn for environments marked production. |
| FR-09 | Sequential execution | Run enabled steps once in order using existing HTTP execution service; wait for completed response before tests and next step. |
| FR-10 | Assertions | Support status equality/range and JSON-path value existence/equality; show expected and actual values. |
| FR-11 | Schema validation | Apply existing request schema test after complete response if enabled; reuse existing validator and configuration; report failures. |
| FR-12 | Failure policy | Stop at first failed step by default; mark remaining enabled steps skipped; disabled steps remain disabled. HTTP success default is 2xx unless explicitly configured with status assertion. |
| FR-13 | Cancellation and timeout | Cancel active request through existing transport if supported; no further steps start; per-step timeout yields clear failure. |
| FR-14 | Execution diagnostics | Show per-step status, timing, redacted resolved request, response preview, assertion and schema results; distinguish transport, HTTP, binding and test failures. |
| FR-15 | Auto-save | Persist definition changes with saving/saved/error indicators; do not lose unsaved edits silently. |
| FR-16 | Latest run summary | Show current/latest session execution summary; durable history and historical comparison are V1.1. |
| FR-17 | Permissions | Reuse existing project access rules; references cannot bypass request/project authorization. |
| FR-18 | Secret handling | Mask sensitive values in UI and diagnostic persistence; no secret export or logging; runtime-only values isolated per execution. |

## 4. Main user journey
Create pipeline → add Login and Create order requests → choose environment → map login token into Authorization override → configure assertions and existing schema test → resolve preflight warnings → run → inspect failed step → correct mapping → rerun entire pipeline.

## 5. Edge cases and policies
- Deleted or inaccessible request: mark broken reference, block run, offer replace/remove; never silently skip.
- Renaming a step does not break mappings (stable identity); deleting/reordering/disabling a source may invalidate dependencies.
- Missing binding differs from null; missing values fail resolution rather than becoming an empty string.
- Empty pipeline or all disabled: run unavailable.
- Definition edits during run affect future runs only; current execution uses immutable snapshot. One active run per pipeline in MVP.
- Non-JSON bodies may expose status, headers and raw text within limits; JSON selectors require parsed JSON.
- A failed schema test is not a transport failure; retain distinct diagnostics.
- Cancellation cannot undo requests already sent. Never promise rollback or safe replay of mutations.
- Production warnings do not imply the app can reliably infer an environment's sensitivity; use explicit environment metadata or user confirmation policy.

## 6. Non-functional requirements
| ID | Requirement / proposed release gate |
|---|---|
| NFR-01 | Local execution without mandatory cloud service; project sync behavior follows existing product policy. |
| NFR-02 | No blocking HTTP or heavy parsing on UI thread; UI remains responsive during runs. Benchmark 100-step definition and representative response sizes on supported desktop platforms. |
| NFR-03 | Bound response previews and runtime payload retention; initial proposal 1 MiB preview per response and 32 MiB aggregate retained outputs, subject to transport audit. Never silently truncate data used in a binding; fail explicitly if unavailable. |
| NFR-04 | Typed, deterministic resolution without eval or arbitrary code; redaction covers headers, configured secret paths and propagated secret values. |
| NFR-05 | Keyboard-accessible editor, visible focus, status text plus icon, accessible contrast and screen-reader labels. |
| NFR-06 | Existing request editor, schema tests and collections remain backward compatible. |
| NFR-07 | Atomic persistence and versioned definition format; migration and failure recovery tested. |
| NFR-08 | No telemetry payloads, raw credentials or response bodies by default. |

## 7. Success metrics (proposed usability targets, not measured)
- At least 4/5 developers in formative testing can create and run a two-request authenticated pipeline unaided within five minutes.
- At least 4/5 can locate and correct a broken binding within two minutes.
- Zero known original-request mutations, credential leaks or unauthorized cross-project references in release tests.

## 8. Roadmap
- MVP: FR-01–18, sequential list editor, request references, mapping, assertions, existing schema tests, latest run diagnostics.
- V1.1: persistent execution history with redacted snapshots, run selected/until/from step with validated context, explicit retry controls, comparison.
- V1.2: conditional branches, delays, loops, transforms and configurable failure policies.
- V2: parallel execution, reusable sub-pipelines, canvas projection and breakpoints.
- V3: CLI/CI integration, scheduling and import/export; revisit security and execution placement.

## 9. Open technical validation
Actual database schema, Flutter state management, HTTP transport cancellation, schema validator API, environment secret metadata, sync policies and project permissions must be inspected before implementation. Numerical limits and HTTP assertion policy are proposed defaults, not previously approved product decisions.
