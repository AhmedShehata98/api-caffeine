# API Caffeine — Pipeline Data Model

**Status:** Logical proposal; adapt to existing storage and Dart conventions after repository inspection.  
**References:** [PRD](PRD.md) · [UX](UI_UX_SPEC.md) · [Implementation](IMPLEMENTATION_PLAN.md)

## 1. Principles
Use existing project/request/environment identifiers. Store references rather than copies in definitions; use immutable effective configuration snapshots at execution time. Separate persisted definition, volatile run context and redacted diagnostics. No new backend required for MVP. JSON examples are language-neutral contracts, not a database migration.

## 2. Relationships
```mermaid
erDiagram
 PROJECT ||--o{ PIPELINE : owns
 PIPELINE ||--o{ PIPELINE_STEP : contains
 REQUEST ||--o{ PIPELINE_STEP : referenced_by
 PIPELINE_STEP ||--o{ ASSERTION : contains
 PIPELINE ||--o{ RUN : executes
 RUN ||--o{ STEP_RUN : records
 ENVIRONMENT ||--o{ RUN : selected_for
```
RUN and STEP_RUN are session records in MVP; durable storage is V1.1. Assertions are embedded configuration, not necessarily separate tables.

## 3. Definition contract
| Field | Type | Rules |
|---|---|---|
| id | opaque ID | Stable, unique |
| projectId | ID | Existing project; authorization boundary |
| name | string | Nonblank, trimmed |
| description | string? | Optional |
| formatVersion | integer | Start at 1; migration discriminator |
| revision | integer | Increment on committed definition change |
| steps | ordered Step[] | Canonical order; unique step IDs |
| createdAt / updatedAt | ISO UTC timestamp | Existing app convention preferred |

Step: `id`, `name`, `enabled`, `kind: http_request`, `requestId`, `overrides`, `assertions`, `timeoutMs?`. Step IDs are immutable and unique within pipeline. MVP tests are attached to HTTP steps rather than independent nodes. Future step kinds require explicit versioned contracts, not placeholder executors.

Steps may also store `sensitivePaths` as a list of paths rooted at `body`, `headers`, `text`, or `status`. For example, `[["body", "accessToken"]]` marks that response value as sensitive. Bindings to a marked value, its descendants, or its containing object inherit sensitivity. Requests containing sensitive inputs conservatively mark their outputs sensitive for later steps.

```json
{
  "id": "pipe_checkout",
  "projectId": "project_shop",
  "name": "Checkout",
  "formatVersion": 1,
  "revision": 3,
  "steps": [
    {"id":"s_login","name":"Login","enabled":true,"kind":"http_request","requestId":"req_login","overrides":[],"assertions":[{"id":"a1","source":"status","operator":"equals","expected":200}]},
    {"id":"s_order","name":"Create order","enabled":true,"kind":"http_request","requestId":"req_order","overrides":[{"target":{"kind":"header","key":"Authorization"},"operation":"set","value":{"kind":"template","text":"Bearer {{steps.s_login.response.body.accessToken}}"}}],"assertions":[{"id":"a2","source":"status","operator":"equals","expected":201}],"timeoutMs":30000}
  ]
}
```
Timestamps omitted from example for brevity.

## 4. Overrides and value model
Override operation: `set` or `remove`. Target: URL, header (case-insensitive key), query parameter (stable entry identity if duplicate keys supported), or body (whole body for MVP; structured field mapping via JSON template tree). Header/query merge must preserve existing transport semantics; no implicit conversion between raw and JSON bodies. `remove` has no value. Auth and content-type resolution follow existing request engine; inspector must show effective values and conflicts.

Value variants: literal JSON value; reference (`source`, `stepId?`, `path`); template (string with embedded expressions). Normalize expressions into parsed references at validation/runtime. JSON body tree may contain typed reference leaves. Whole-value references preserve numbers, booleans, arrays, objects and null; interpolation inside text yields strings. Object-to-string coercion is disallowed unless explicitly supported. Missing path is an error, not null.

The header override editor stores text as a template and replaces an existing override using case-insensitive header-name matching. Its set, remove, and reset actions affect only the pipeline step, never the saved request. For `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, and `X-API-Key`, the editor accepts a single variable reference with an optional `Bearer ` prefix; it does not save literal credentials in those headers. Use secret environment variables for credentials in other headers too.

The query editor matches parameter names case-sensitively. Setting or removing an override affects all inherited occurrences with that exact name. Recognized credential parameter names require a single variable reference and mark the request's response as sensitive; other credential parameters should also use secret variables.

The URL editor stores a pipeline-local URL template and leaves the saved request unchanged. It rejects literal user-info credentials and literal values for recognized credential query parameters; use secret variables for credentials. A URL containing variables is validated again when it resolves during execution.

Body replacements retain the saved request's JSON or raw body format and record that format with the override. In JSON mode, a variable occupying an entire JSON string becomes a typed reference; variables inside longer strings interpolate as text. Literal JSON mode preserves expression-looking text. The editor rejects literal values in recognized sensitive JSON fields. Other body fields can also contain secrets and should use secret variables. Form-encoded bodies can be removed but not replaced. Preflight blocks a replacement if the saved request's body format changes.

Canonical syntax: `{{steps.s_login.response.body.accessToken}}`, `{{env.BASE_URL}}`. Use bracket notation for unusual keys/array indices, define escaping and parse with a restricted grammar; no eval, function calls or prototype traversal. UI shows friendly step name but stores stable ID. No forward/self references. Disabled source is invalid. Detect dependencies from parsed references, not a separate manually maintained graph.

## 5. Assertions and schema testing
Assertion fields: id, source (`status` or `body`), path? (required for body), operator (`equals`, `exists`, `in_range`), expected? (required except exists; range has min/max), enabled (default true). Strict typed equality; status range inclusive. All enabled assertions must pass. Default 2xx criterion applies when no enabled status assertion is configured. Reuse existing request-level schema settings and validator; do not duplicate schema definitions. Snapshot their effective settings at run start. If schema validation fails or cannot execute, fail step with distinct reason.

## 6. Runtime models
Run: id, pipelineId, definitionRevision, environmentId?, startedAt, endedAt?, status, effectiveSnapshot (memory only, may contain secrets), stepRuns, cancellation token (runtime only).

StepRun: id, runId, stepId, order, status, startedAt?, endedAt?, durationMs?, httpStatus?, failureKind?, redactedDiagnostics, assertionResults, schemaResult?.

Statuses:
- Run: queued → running → passed | failed | cancelled.
- Step: pending → running → passed | failed | cancelled; pending → skipped | disabled.
- Failure kinds: invalid_binding, missing_request, unauthorized, timeout, transport, http_status, assertion, schema, resource_limit, internal.

ExecutionContext (ephemeral): environment snapshot, resolved request configuration, outputs keyed by step ID (body, raw text when supported, headers, status, duration), taint metadata, cancellation state. Never reuse between runs in MVP. Release sensitive data when run completes; retain only bounded redacted diagnostics for session display.

## 7. Persistence and lifecycle
- Persist definition atomically using existing storage abstraction; revision guards stale writes where supported.
- Project deletion follows existing cascade policy; request deletion leaves a broken reference rather than deleting dependent steps.
- Duplicate pipeline creates new pipeline/step IDs and rewrites internal references; external request IDs stay unchanged. Duplicate single step creates new ID; existing consumers keep original reference.
- Reordering preserves IDs and triggers preflight. Deleting or disabling source reports downstream impact before committing.
- Existing request changes are inherited on next execution; current run stays fixed.
- No raw effective snapshot stored in history. V1.1 history stores redacted versioned definition metadata, diagnostics and retention settings; historical data is not executable without fresh authorization and inputs.

## 8. Security and limits
Validate project ownership and referenced request access on load and execution. Secret references inherit existing environment protection; mark sensitive header/cookie fields and configured response paths, propagate sensitivity through mappings. Unknown/unclassified bodies can contain secrets: default to session-only bounded previews, redact known sensitive data, do not claim perfect detection. Never persist resolved secrets. Use existing HTTP transport controls and enforce cancellation/size limits; fail explicitly when required source output exceeds supported limits.

## 9. Validation checklist
Unique IDs; supported format; valid project ownership; valid step/request reference; valid override target; valid expression grammar; earlier enabled sources; valid assertion operands; positive bounded timeout; nonempty executable steps. Runtime additionally checks actual path existence/type, authorization and cancellation.

## 10. Deferred decisions
Physical tables vs existing document store, concrete Dart types, sync conflict strategy, ID generation, secret metadata and schema validator interface require repository audit. Proposed logical model intentionally avoids new database tables until justified.
