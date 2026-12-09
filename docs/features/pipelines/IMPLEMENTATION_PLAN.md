# API Caffeine — Pipelines Implementation Plan

**Status:** Planning only. Do not implement until project audit and MVP scope review are complete.  
**Sources:** [PRD](PRD.md) · [Data model](DATA_MODEL.md) · [UX](UI_UX_SPEC.md)

## 1. Engineering approach
Extend the existing desktop API client with a cohesive feature module. Reuse existing request transport, environments, schema validator, project authorization, storage, design system and state management. Prefer small pure functions and explicit state transitions over a generic workflow engine. No unrelated refactors or new framework dependencies without justification. Suggested boundaries below are logical, not mandatory folder names.

## 2. Phase 0 — Repository discovery and contracts
- Locate actual request model/repository, project and permission model, environment resolver, HTTP executor, response completion event, schema test service, persistence/migrations, sync behavior, request editor and desktop layout.
- Verify transport cancellation, timeout semantics, streaming/response size limits, secret metadata and serialization behavior. Identify existing tests and supported platforms.
- Map PRD requirements to actual integration points. Record gaps and proposed changes; resolve incompatible contracts before coding. Confirm scope differences: attached assertions instead of standalone steps, session-only latest run, no templates in MVP.
- Produce a short technical decision record for persistence, expression grammar, override precedence, snapshotting and security; confirm proposed resource limits and failure policy.
**Exit:** concrete integration map, approved decisions, baseline test results, no unplanned schema or transport rewrite.

## 3. Phase 1 — Definition and persistence (FR-01–04, 15, 17)
Implement versioned pipeline/step definition, IDs, repository adapter, atomic save and revision handling using existing conventions. Implement create/rename/duplicate/delete, collection-to-pipeline selection, reorder/disable/remove and project access validation. Preserve broken references and rewrite internal IDs on duplicate. Migration must preserve existing data and support safe rollback or documented recovery.
**Tests:** round-trip serialization, corrupt/unsupported version, duplication reference rewrite, save conflict/failure, deleted requests, unauthorized project access, migration on fixture copy.
**Exit:** definitions persist and reload; no original request mutations.

## 4. Phase 2 — Resolution and validation (FR-05–08)
Build restricted expression parser and typed resolver; support environment and earlier step references. Implement override merge using existing request semantics, preflight dependency checks and effective request snapshot. Use stable identity, distinguish missing vs null, avoid eval. Build redaction/taint tracking at this boundary, not after UI logging. Check permissions on snapshot and dispatch. Define resource-budget behavior and response-output retention strategy.
**Tests:** parser grammar/escaping, unusual keys, array paths, forward/self/disabled sources, null vs missing, header casing, repeated query keys, JSON typed values, template interpolation, remove/reset overrides, secret propagation, snapshot isolation.
**Exit:** deterministic resolution; invalid definitions blocked; sensitive values never present in diagnostic serialization.

## 5. Phase 3 — Sequential runner (FR-09–14, 16, 18)
Implement per-run context and state machine. Reuse transport and await complete response. Run default HTTP status criterion or explicit status assertion, then all configured assertions and existing enabled schema test; retain distinct failure results. Stop on failure, skip remaining enabled steps, retain disabled states. Implement cancellation and timeouts; handle late callbacks with run ID/state guards. Bound memory and redact diagnostics before publishing; release raw context at completion. Permit one active run per pipeline.

```text
preflight → flush save → snapshot → running
  for each enabled step:
    check cancellation/access → resolve inputs → execute HTTP
    → await complete response → evaluate tests → publish redacted result
    → fail/stop OR retain bounded outputs for subsequent step
  finalize run → release raw context
```
Recheck preflight after save/snapshot if state changed. Never automatically retry mutations. Cancellation cannot undo external side effects. If transport cannot truly abort, report that limitation and prevent subsequent dispatch.
**Tests:** deterministic fake executor, ordered calls, schema validation after completion, custom non-2xx expected status, binding error, transport failure, timeout, cancellation race, oversized output, run isolation, duplicate run prevention, no secret leakage.
**Exit:** headless integration scenarios pass without UI; request/schema regression suite passes.

## 6. Phase 4 — Editor and mapping UI (FR-01–08, 15, 17)
Integrate project explorer, creation dialog and context menus. Build step list, reorder controls, request picker, inspector tabs, override editor and mapping picker. Wire auto-save and preflight issues to repository and validation service. Reuse existing request/JSON tree components. Implement responsive desktop panes and keyboard interactions. No fake results or unimplemented advanced controls.
**Tests:** create from blank/collection/context menu, search and keyboard navigation, reorder/delete dependencies, mapping from schema/sample/manual path, reset override, save failure, missing request recovery, narrow layouts.
**Exit:** developer can build authenticated two-step pipeline without code or touching original requests.

## 7. Phase 5 — Execution UI and diagnostics (FR-08–14, 16, 18)
Connect run/stop to runner, environment selection and production warning. Render state transitions, live duration, summary and selected-step details. Display redacted request/response, assertion/schema results, failure links, truncated payload indicators. Clearly label latest run as session-only. Ensure current run revision is visible when definition changes.
**Tests:** success/failure/skipped/disabled/cancelled states, failure navigation, secret masking, save-before-run, editing during run, console behavior, accessibility announcements.
**Exit:** end-to-end success and failure walkthroughs pass; no raw runtime context exposed to view state or logs.

## 8. Phase 6 — Hardening and release
- Run existing request editor/collections/schema tests and migration tests; exercise local-only use and existing sync/access policies.
- Use local mock HTTP server for deterministic scenarios: login token, CRUD, missing property, expected 404, invalid schema, non-JSON, timeout, cancel and large responses. No production endpoint tests by default.
- Benchmark 100-step editing and representative payloads; validate proposed budgets, UI responsiveness and cleanup across supported desktop platforms.
- Security review: authorization, expression injection, secret propagation, logging, previews, crash/error reporting and exports. Verify no new remote execution surface.
- Conduct keyboard and formative developer usability tests; compare to PRD targets; document results rather than asserting success without evidence.
- Add concise user documentation and known limitations. Use existing feature flag/release process if available; do not introduce a flag framework solely for this feature.
**Exit:** all MVP acceptance criteria verified, no release-blocking defects, no secret leak, no existing request regression, approved migration/recovery plan.

## 9. Traceability
| Requirement | Implementation phases |
|---|---|
| FR-01–04 | 1, 4 |
| FR-05–07 | 2, 4 |
| FR-08 | 2, 5 |
| FR-09–14 | 3, 5 |
| FR-15 | 1, 4 |
| FR-16 | 3, 5 |
| FR-17 | 1, 2, 4, 6 |
| FR-18 | 2, 3, 5, 6 |
| NFR-01–08 | 0–6, release verification in 6 |

## 10. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Request configuration drift | Immutable runtime snapshot; show inherited configuration and revision |
| Broken bindings after edits | Stable IDs, dependency preflight, actionable UI |
| Secrets in responses | Runtime isolation, taint propagation, bounded redacted diagnostics; no durable raw payloads |
| Duplicate side effects | No automatic retry; clear cancellation semantics and explicit future replay safeguards |
| Memory pressure | Budget previews/outputs, release context, fail explicitly when binding data unavailable |
| Scope creep | Sequential-only MVP; defer generic graph, scripting and automation |
| Existing sync incompatibility | Audit first; reuse project policy, do not silently invent cloud synchronization |

## 11. Future milestones
V1.1: persisted redacted run history and safe partial-run context validation. V1.2: structured control-flow semantics before UI; branch-scoped outputs and loop limits. V2: bounded parallelism, merge semantics, canvas projection and sub-pipeline recursion checks. V3: explicit headless execution contracts, credential handling, scheduling and import/export. Separate PRDs/data-model revisions when each milestone begins.

## 12. Agent execution instructions
Read all four documents and existing project documentation before editing. Treat repository evidence as authoritative for integration details; surface conflicts rather than silently replacing existing architecture. Implement phases in dependency order with focused tests; report changed files, tests actually run, failures, migration implications and remaining blockers. Do not implement deferred features or redesign unrelated screens. No estimates until discovery. This plan has not been executed or validated against the source repository.
