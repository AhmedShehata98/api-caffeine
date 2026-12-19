# Analysis techniques

Choose a technique only when it answers a material question.

| Technique | Use when | Output |
|---|---|---|
| Interviews | Stakeholder intent or constraints are unclear | Questions, evidence, needs, follow-ups |
| Workshop | Teams disagree or cross-functional workflows are unclear | Options, conflicts, decisions, owners |
| Document analysis | Existing policy, PRD, tickets or contracts exist | Sourced requirements and inconsistencies |
| Observation | Actual operations may differ from documentation | Observed process and exceptions |
| Five Whys / fishbone | Root cause is uncertain | Hypotheses and evidence needed; not proof of causation |
| SIPOC | Process boundaries are unclear | Suppliers, inputs, process, outputs, customers |
| Swimlane / BPMN-style modeling | Handoffs, roles and decisions matter | AS-IS/TO-BE flow with exceptions |
| Decision table | Rules interact or produce different outcomes | Conditions, actions, precedence, uncovered cases |
| State transition model | Entity lifecycles matter | States, events, guards, actions, invalid transitions |
| Context diagram | System boundaries and integrations are unclear | Actors, systems, information flows |
| Domain model | Business vocabulary or relationships are unclear | Entities, cardinalities, invariants, glossary |
| Gap analysis | Current and desired capabilities differ | Gap, consequence, candidate response, evidence |
| Impact analysis | Existing behavior will change | Affected requirements, processes, roles, data and tests |
| Options analysis | Multiple solutions are plausible | Benefits, costs, risks, constraints, confidence, recommendation |

## Elicitation prompts

Ask: What triggers the process? Who performs each step and who approves? What happens when information is missing, duplicated, invalid, late or unauthorized? What policies govern decisions? What does success look like and how is it measured? What must remain unchanged? Which claims need evidence? Who can resolve disagreements?

## Process modeling

Record trigger, preconditions, actor, inputs, normal flow, branches, exceptions, handoffs, outputs, postconditions and metrics. Compare AS-IS to TO-BE step by step. Label unverified steps. Use swimlanes when ownership matters and state models when lifecycle matters.

## Rule analysis

Use decision tables for combinations of conditions, explicitly covering defaults, precedence and conflicting rules. Use boundary examples and negative scenarios. Distinguish business policy from UI validation and implementation constraints.
