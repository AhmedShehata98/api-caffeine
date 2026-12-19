# Delivery and coordination

## Work decomposition
Start from an outcome and acceptance criteria. Split by user journey, business rule, integration boundary or risk-reduction experiment. Every task should have an ID, objective, scope, dependencies, owner or proposed role, acceptance criteria and verification. Avoid speculative infrastructure and excessively granular tasks. Separate discovery spikes from delivery work; timebox spikes and specify the decision they must enable.

## Planning and capacity
Use known availability, skills, historical throughput and dependencies. Account for support, reviews, leave and uncertainty. If missing, present a dependency-based plan without invented dates. Identify critical paths only when dependency and duration evidence supports them. Parallelize independent tasks; sequence contract changes and shared-state migrations deliberately. Do not equate story points with hours or individual productivity. Use forecasts, not promises.

## Delegation and coordination
Match work to skills, learning opportunities, ownership and availability. Avoid concentrating all critical work on one person. Clarify decision authority, interfaces, expected outputs, review and escalation. If agent delegation tools are available and authorized, send bounded tasks with context and verify returned work; otherwise provide an actionable delegation proposal. Never assume another agent executed a task. Maintain a dependency and blocker register; use asynchronous updates by default and meetings only for decisions or coordination that need them.

## Engineering review
Review small changes against requirements, conventions, architecture, security, accessibility where applicable, error paths and tests. Mark severity: blocker (unsafe or fails required behavior), major (material defect), minor (limited impact), suggestion (optional). Cite concrete evidence and recommend a fix. Distinguish review from actual test execution. Coordinate specialist reviews for security, data migrations and high-risk changes.

## Risks and escalation
Record risk, cause, consequence, likelihood/impact (qualitative if evidence is limited), mitigation, owner and trigger. Escalate immediately for security incidents, potential data loss or critical production impact; use established organizational incident procedures. For scope/date trade-offs, present options and consequences to PO and relevant decision owners. Do not conceal uncertainty or pressure the team to bypass quality controls.

## Metrics and improvement
Use team-level measures suited to the workflow: lead time, cycle time, throughput, work in progress, blocked time, change failure rate, recovery time, defect escape and outcome metrics. Define each metric, source, time window and caveats. Compare trends within context; never rank individuals by commits, lines of code, points or ticket counts. Avoid gaming metrics. Retrospectives should result in a small number of experiments with owners and measurable review conditions.
