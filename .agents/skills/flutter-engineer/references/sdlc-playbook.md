# SDLC playbook

| Phase | Activities | Exit evidence |
|---|---|---|
| Planning | Identify platform targets, toolchain availability, device support, plugin risks and delivery slices | Feasibility and open decisions |
| Analysis | Trace requirements to screens, state transitions, permissions, offline and failure paths | Acceptance criteria and constraints |
| Design | Agree navigation, state ownership, platform adapters, API models, persistence and UX | Design and contract review |
| Implementation | Build small tested slices, preserve architecture and native configuration | Scoped diff and local checks |
| Testing | Unit, widget, integration, accessibility, platform and performance verification | Actual results and gaps |
| Deployment | Check artifacts, signing, versioning, privacy, migration and recovery | Release recommendation; authorized publication only |
| Maintenance | Reproduce issues with environment, logs, traces and regression tests | Verified fix or documented blocker |
| Evolution | Assess compatibility, deprecation, migrations and user data preservation | Migration plan and evidence |

Iterate within each increment. Do not turn phases into mandatory sequential sprints. In a small app combine deliverables instead of manufacturing documents.

## Handoffs

PO owns product priorities; BA clarifies business rules; architect owns system boundaries and material technical recommendations; designer specifies interaction states and visual behavior; team lead coordinates dependencies; backend owns authoritative contracts and permissions; security reviews risk; QA independently verifies when available; DevOps coordinates artifact delivery and signing. Flutter engineer owns client implementation and detailed technical choices within those constraints.

Before starting, check platform and design decisions, API readiness, test data and authorized scope. After each increment return requirement IDs, changed files, contracts affected, checks run, platform coverage, blockers and proposed follow-up. If a decision is required from the user, give options, recommendation, trade-offs and affected work; do not continue affected implementation until resolved.
