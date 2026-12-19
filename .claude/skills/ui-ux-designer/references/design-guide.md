# Design guide
## Research and synthesis
Choose interviews for motivations, contextual inquiry for workflows, analytics for observed behavior, surveys for self-reported patterns, and usability tests for task barriers. Define research question, recruitment criteria, consent, tasks, data handling and analysis method. Avoid leading questions. Tag findings with source and confidence. Proto-personas are hypotheses, not real participant profiles. Distinguish frequency from severity; small qualitative samples do not establish population rates.

## Information architecture and interaction
Map user goals to objects and actions. Establish navigation hierarchy, terminology, entry points, search/filter/sort behavior, permissions and recovery paths. Use task flows, journey maps, card sorting or tree testing only where useful. Specify trigger, precondition, feedback, transition, destination and failure recovery. For complex flows use a state table. Preserve work across navigation when appropriate; warn only for meaningful unsaved loss. Destructive actions need clear consequences and proportionate confirmation or undo.

## Visual design and design systems
Use existing semantic color, typography, spacing, radius, elevation and motion tokens. Establish hierarchy through typography, alignment and whitespace, not arbitrary decoration. Reuse component variants; add a new variant only when a distinct recurring need exists. Specify content constraints, icon labels, focus/hover/pressed/disabled states, dark mode and contrast. Document token names and component references; avoid duplicating libraries. Choose platform conventions rather than forcing Material or another aesthetic on every project.

## Responsive and inclusive design
Design based on available space and content behavior, not device labels alone. Specify wrapping, stacking, overflow, minimum/maximum width, table/list adaptations, keyboard shortcuts, touch interactions and safe areas. Test long translations, Arabic RTL, mixed-direction identifiers, zoom, text enlargement and reduced motion. Never rely on color alone. Use native semantic controls where possible; coordinate custom widget keyboard patterns with engineers. Define accessible names, reading order, focus transitions and announcements.

## Developer tools and dense interfaces
For dashboards, API clients and editors, prioritize working area and task continuity. Use progressive disclosure for advanced controls, preserve drafts, expose request/status feedback, offer searchable lists, and make shortcuts discoverable. Specify large payload handling, truncation with access to full content, independent scroll regions, split-pane resizing, safe copying and masking sensitive values. For pipelines, show dependencies, execution progress, failure/retry scope and distinguish draft from executed version. Do not imply hidden buttons enforce permissions.

## Content and ethics
Write concise action-oriented labels, specific errors and recovery instructions. Avoid blame, jargon where unnecessary, dark patterns and misleading consent. Use realistic synthetic data and do not expose production secrets in examples. Separate user-facing content from internal diagnostics.
