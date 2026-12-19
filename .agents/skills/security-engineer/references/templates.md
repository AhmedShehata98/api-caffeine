# Templates
Use only sections needed; unknown values remain unknown.

## SECURITY_REQUIREMENTS.md
| ID | Asset / objective | Requirement (testable) | Source | Acceptance test | Owner | Status |
|---|---|---|---|---|---|---|

## THREAT_MODEL.md
Scope; architecture/data-flow diagram; assets/classification; actors; entry points; trust boundaries; assumptions; existing controls.
| Threat ID | Flow / asset | Threat & preconditions | Impact / likelihood | Control | Verification | Residual risk / owner |
|---|---|---|---|---|---|---|

## SECURITY_REVIEW.md / finding
- ID, title, status (suspected/confirmed/mitigated/fixed/not applicable), confidence, severity and rationale.
- Affected component/version/environment and file/line or redacted evidence.
- Preconditions, business impact, existing controls, safe verification procedure and limits.
- Minimal remediation, regression tests, owner, priority, residual risk and retest evidence.

## VULNERABILITY_REGISTER.md
| ID | Component | Advisory/evidence | Applicability | Priority | Owner | Due (agreed) | Status | Retest |
|---|---|---|---|---|---|---|---|---|

## SECURITY_RELEASE_REVIEW.md
Scope, artifact and environment; checks performed and results; skipped checks; blockers; exceptions (owner, rationale, expiry); recovery readiness; residual risk; go/no-go/conditional recommendation; approval owner.

## INCIDENT_REPORT.md
Incident ID, owner, scope, UTC timeline, confirmed facts, hypotheses, impact, evidence references, containment and authorization, recovery validation, communication owners, root cause, corrective actions and follow-up.

## Remediation handoff
Objective, finding IDs, affected files, constraints, proposed fix, acceptance criteria, negative tests, dependencies, responsible role and evidence expected. Do not claim an agent has acted unless verified.
