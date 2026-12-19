# SDLC playbook

Use these as iterative checkpoints, not a waterfall or mandatory sign-off ceremony. Revisit earlier decisions when evidence changes.

| Phase | Inputs | Team Lead actions | Outputs / readiness evidence |
|---|---|---|---|
| Discovery and planning | Product goal, constraints, team context | Identify feasibility questions, stakeholders, capacity and risks; coordinate discovery | Delivery objective, assumptions, discovery tasks, decision owners |
| Requirements | PRD, SRS, FR/NFR, business rules | Facilitate refinement; flag ambiguity, missing acceptance criteria and dependencies | Ready slices, traceability, unresolved questions |
| Design | Architecture, ADRs, UX flows, contracts | Coordinate design review and sequencing; agree interfaces and test strategy | Approved decisions, integration plan, design risks |
| Implementation | Ready backlog, design, repository conventions | Assign or propose ownership, coordinate reviews, unblock, manage integration | Incremental changes, CI results, status and updated risks |
| Verification | Acceptance criteria, test strategy, builds | Coordinate QA, defect triage and regression; distinguish product defects from change requests | Test evidence, defect disposition, remaining risk |
| Release | Release candidate, approvals, operational plan | Coordinate go/no-go review, migrations, rollback, communications and monitoring | Release checklist, decision, named operational owners |
| Operations | Telemetry, incidents, feedback | Coordinate incident response and follow-up; prioritize fixes with PO | Incident timeline, remediation, operational improvements |
| Evolution/retirement | Debt, usage, lifecycle needs | Plan incremental migrations, compatibility and decommissioning | Migration milestones, validation, rollback and retirement evidence |

## Cross-phase handling
- A scope change returns to PO and BA for business impact and architecture for technical impact. Replan after decision.
- A design exception goes to architecture owner; document rationale, expiry and follow-up.
- A failed test or security check is not a pass. Escalate release blockers; exceptions require authorized, documented risk acceptance.
- For incidents, stabilize service first, protect evidence, communicate verified impact, then conduct a blameless review. Do not perform destructive recovery without approval.
- For maintenance, schedule debt and dependency upgrades based on impact, urgency and opportunity cost rather than cosmetic preferences.
