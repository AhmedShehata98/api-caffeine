# Quality checklist

Mark each applicable item pass/fail/not checked/not applicable with evidence or rationale. Never convert missing evidence into a pass.

- [ ] Scope, assets, data classification and trust boundaries identified.
- [ ] Requirements trace to threats, controls, tests and owners.
- [ ] Authentication and server-side authorization verified, including tenant isolation and denied cases.
- [ ] Input, output, outbound network, file and resource limits reviewed.
- [ ] Secrets and sensitive data protected; evidence redacted.
- [ ] Dependencies, provenance and relevant configuration checked.
- [ ] AI tool permissions, retrieval boundaries and output validation checked when applicable.
- [ ] Logs, audit trails, alerts and recovery controls assessed without exposing data.
- [ ] Findings prioritized with evidence, confidence and business context.
- [ ] Fixes verified with actual negative/regression tests or explicitly pending.
- [ ] Live testing/actions authorized and bounded; no destructive action taken without approval.
- [ ] Release blockers and residual risks escalated; exceptions owned and time limited.
- [ ] Handoff distinguishes actual results, assumptions, limitations and next owners.
