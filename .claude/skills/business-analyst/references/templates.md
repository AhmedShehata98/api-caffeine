# Business analysis templates

Use only applicable sections; mark unknowns rather than fabricating details.

## Business requirements / software requirements specification

1. Executive summary and problem statement
2. Business objectives and measurable outcomes (baseline, target, timeframe, source)
3. Stakeholders, actors, decision authority
4. Scope and exclusions
5. AS-IS and TO-BE processes
6. Business, stakeholder, functional, non-functional and transition requirements
7. Business rules, permissions, domain model and glossary
8. Data, integrations, exceptions and operational constraints
9. Traceability, acceptance criteria and UAT
10. Risks, dependencies, assumptions and open decisions

## Requirement record

| Field | Value |
|---|---|
| ID | FR-001 (stable) |
| Title | Short capability name |
| Statement | The system shall [observable behavior] under [condition]. |
| Source / evidence | Stakeholder, document or observation reference |
| Business objective | BR-001 |
| Rationale | Why needed |
| Priority | Proposed or confirmed; owner and rationale |
| Status | Proposed / confirmed / deferred / rejected |
| Dependencies | Related IDs |
| Acceptance criteria | Given / When / Then, including relevant failure cases |
| Open questions | Unknowns and validation owner |

Example (illustrative, not a confirmed project requirement): FR-001: A workspace admin shall be able to revoke a pending invitation. Given an unused pending invitation, when an authorized admin revokes it, then subsequent redemption is rejected and the invitation is marked revoked. Include unauthorized and already-redeemed scenarios; define concurrency behavior if relevant.

## Business rule

ID, statement, scope, source, conditions, outcome, precedence, exceptions, examples, linked requirements, validation owner.

## Stakeholder register

| Actor | Need / concern | Decision authority | Impact | Elicitation method | Open question |
|---|---|---|---|---|---|

## Gap and impact analysis

| ID | Current state | Desired state | Gap | Business impact | Candidate response | Evidence / uncertainty |
|---|---|---|---|---|---|---|

For change impact also record affected requirement IDs, roles, data, integrations, operational processes, compatibility, migration, tests, risks and approval status.

## Traceability matrix

| Objective ID | Stakeholder need ID | Requirement ID | Rule ID (if applicable) | Acceptance / UAT ID | Status / evidence |
|---|---|---|---|---|---|

Trace both ways. Flag objectives with no requirements, requirements with no justified source, and requirements with no verification method. Use many-to-many links where appropriate.

## UAT scenario

ID, linked requirement IDs, business actor, preconditions, test data, steps, expected outcome, actual outcome (not run initially), status (not run/pass/fail/blocked), evidence, tester and approval owner. Cover normal, alternate, negative and boundary flows proportionate to risk.

## Decision log

ID, question, context, options, evidence, recommendation, trade-offs, decision owner, status, confirmed decision/date if available, affected IDs.
