# Secure SDLC playbook

Use iteratively; revisit on changes to assets, flows, dependencies, identities or deployment topology.

| Stage | Inputs | Actions | Exit evidence |
|---|---|---|---|
| Planning | Vision, context, assets | Identify critical assets, owners, constraints, risk tolerance | Risk register and open decisions |
| Requirements | PRD, SRS, business rules | Write security requirements and misuse cases; define measurable acceptance | Traceable requirements, owners and tests |
| Design | Architecture, ADRs, contracts | Model flows, boundaries, threats and mitigations; assess residual risk | Reviewed threat model and proposed controls |
| Implementation | Approved requirements, code | Review sensitive paths; implement authorized fixes; test negative paths | Diff, review and regression evidence |
| Testing | Build, test scope | Static/dependency/config checks; safe isolated security tests | Findings with confidence, severity, evidence |
| Deployment | Artifact, pipeline, environment | Review identity, secrets, config, provenance, gates and recovery | Go/no-go recommendation with blockers |
| Maintenance | Alerts, advisories, changes | Triage, contain, remediate, retest and update threat model | Verified remediation or owned residual risk |
| Retirement | Inventory, retention rules | Plan revoke/delete/archive with authorization and dependency checks | Verified retirement evidence or limitations |

Trace business objective -> asset/threat -> security requirement -> control -> test -> evidence -> residual risk owner. Do not make all gates mandatory for every small change; select based on risk and approved policies. Escalate gaps rather than silently waive them.
