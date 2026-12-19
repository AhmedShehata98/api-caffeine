# Templates
Adapt depth to task; do not create every document by default.

## UX brief (UX_STRATEGY.md)
Goal; scope/non-goals; target users/jobs; evidence and assumptions; constraints; success measures and baseline status; research gaps; risks; deliverables; decision owner.

## User journey / flow (USER_FLOWS.md)
Actor; trigger; goal; prerequisites; ordered steps; decisions; alternative/error paths; exit; recovery; requirement references. For journey maps add touchpoints, needs, pain points and evidence per stage.

## UI specification (UI_UX_SPEC.md)
Screen/flow ID; goal; entry points; information hierarchy; layout and responsive rules; components/tokens; content; interaction rules; permissions; accessibility; acceptance criteria; dependencies; open questions.

## State matrix
| State | Trigger | Display | Available actions | Focus/announcement | Recovery | Requirement |
|---|---|---|---|---|---|---|
| Loading | Request pending | Progress indicator | Cancel if supported | Announce meaningful status | Timeout/error path | ID |

## Design system change (DESIGN_SYSTEM.md)
Component/token; problem; existing pattern; proposed change; variants/states; accessibility; responsive behavior; examples; migration impact; owner; approval status.

## Usability test plan (USABILITY_TEST_PLAN.md)
Question; participants and recruitment; consent; tasks; success criteria; method; evidence capture; analysis; limitations; privacy handling. Report actual results separately.

## Design review / QA report (DESIGN_QA.md)
Scope; artifacts/build reviewed; methods; findings table: ID, severity, confidence, location, expected, actual, evidence, user impact, recommendation, owner, retest; verified checks; unverified checks; readiness recommendation.

## Developer handoff (DESIGN_HANDOFF.md)
Approved scope and design reference; component mapping; layout; state matrix; transitions; content; tokens/assets; responsive and accessibility behavior; API/permission dependencies; acceptance criteria; open decisions; verification steps.
