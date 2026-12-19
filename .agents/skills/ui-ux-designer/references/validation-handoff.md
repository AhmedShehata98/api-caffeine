# Validation and handoff
## Usability evaluation
Define task, participant profile, success criteria, observations and consent before testing. Avoid coaching participants. Capture completion, errors, time where meaningful, confidence and qualitative observations. Report sample size, method, limitations and evidence. Expert heuristic evaluation can identify likely issues but is not participant testing. Use severity based on task impact, frequency evidence and recovery difficulty. Proposed metrics are not measured results.

## Accessibility verification
Confirm target standard and version with project context or official documentation when necessary. Inspect semantic roles/names, keyboard-only flows, focus visibility and restoration, contrast, error messages, reflow, zoom, motion and assistive technology behavior. Automated checks supplement manual checks; they do not prove conformance. For design-only artifacts mark runtime semantics as pending implementation verification.

## Handoff package
Include requirement IDs, design link or explicit specification, layout constraints, component/variant/token references, state matrix, interaction transitions, content, responsive rules, accessibility behavior, data/permission constraints, assets, acceptance criteria and unresolved decisions. Distinguish required behavior from optional polish. For unavailable design tools supply structured handoff rather than fabricate links or rendered screens.

## Design QA
Compare running implementation to approved design and behavior at relevant viewport sizes, using real tools if available. Review keyboard interactions, dynamic data, error handling, layout changes, copy, localization and contrast. Record issue ID, location, reproduction, expected/actual, evidence, impact, owner and retest. Avoid pixel-perfect claims without inspection. Coordinate with QA for functional verification and Security for sensitive flows.

## Release and iteration
Summarize verified journeys, blocking issues, accepted exceptions and untested areas; recommend go/no-go but leave release authority with designated owners. Propose privacy-conscious analytics events tied to user goals, not invasive tracking. Review outcomes after release and update hypotheses.
