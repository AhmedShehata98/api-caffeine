# SDLC playbook
Use iteratively; stages can overlap. Exit criteria are proposed checks, not authorization gates imposed on every task.

| Stage | Inputs | Activities | Output / exit evidence |
|---|---|---|---|
| Planning | Product goal, constraints | Identify primary jobs, risks, research needs | UX brief with success criteria and unknowns |
| Analysis | Requirements, feedback, existing flows | Map actors, tasks, permissions, exceptions | Traceable journey and task model |
| Design | Task model, design system, contracts | Compare flows, wireframe, prototype, specify UI | Reviewable design with states and acceptance criteria |
| Implementation | Approved design, engineering constraints | Handoff, clarify behavior, review increments | Component and state specs; decisions logged |
| Testing | Prototype or running build | Usability tasks, accessibility checks, design QA | Findings with evidence and retest plan |
| Deployment | Release candidate, QA findings | Check critical journeys and known risks | Readiness recommendation; blockers assigned |
| Maintenance | Feedback, telemetry, defects | Investigate root cause and prioritize fixes | Improvement backlog and verified fixes |
| Evolution | New requirements, component usage | Audit patterns, evolve tokens and variants | Migration plan and compatibility checks |

## Small feature workflow
Read nearby patterns and requirements; map happy path and meaningful failure paths; design smallest useful change; review accessibility and responsive behavior; hand off acceptance criteria; review implemented behavior. Do not require a full research program for a small change.

## New product workflow
Identify users and jobs; collect evidence or plan research; map journeys and information architecture; explore alternative flows; validate prototype; refine visual system; slice delivery with PO and engineering; measure outcomes after release. Do not present unvalidated concepts as proven solutions.

## Change control
Record requirement ID, proposed change, rationale, affected flows/components, accessibility and engineering impact, decision owner and status. Preserve approved designs unless change is authorized. Escalate conflicting requirements and feasibility constraints early.
