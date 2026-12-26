# Material 3 audit of the Tauri app

2026-12-23, branch `feature/m3-ui-improvements`. Scope: the desktop UI in `src/`, in both themes, at
1024 × 640, 1280 × 800 and 1920 × 1080. The maintainer kept the 1024 px minimum window, so tablet and
mobile layouts are out of scope. The older Flutter audit is in [ui-audit.md](ui-audit.md).
The rules to follow from now on are in [ui-guidelines.md](ui-guidelines.md).

Each finding is one of three kinds:

- **M3**: differs from published Material 3 guidance.
- **WCAG**: fails WCAG 2.2 A or AA.
- **UX**: a usability problem or an inconsistency inside the app. Not a Material 3 violation.

## 1. Executive summary

The base was sound: colour roles come from generated tokens and Radix supplies most behaviour. The
problems were in the layer above. Every file wrote its own states, fields, tabs, icon buttons and
progress, so they drifted apart, and several failed WCAG AA.

The fix is one hand-written Material layer (`src/styles/material.css`) and a set of shared components
(`src/components/`). All sections now use them.

| axe rule, in the real window | Before | After |
| --- | --- | --- |
| Colour contrast | 91 captures | 0 |
| Invalid tab list structure | 86 | 0 |
| Scrollable area not reachable by keyboard | 8 | 0 |
| No level-one heading, outside open menus | 20 | 0 |

Before and after each cover about 68 states in two themes. While a menu is open, axe still reports
four rules on 18 to 20 captures; see section 6.

## 2. Design audit

### Components

| Severity | Kind | Problem | Why it matters | Solution |
| --- | --- | --- | --- | --- |
| Critical | WCAG 1.4.3 | Avatar initials were 1.6–2.1:1 in light and as low as 3.7:1 in dark | Unreadable initials | Text and tint pairs that pass 4.5:1 |
| Critical | WCAG 1.4.3 | Light syntax colours failed (strings 2.9, comments 3.0, tags 3.4) | Response bodies are the main content | New code colours for both themes |
| High | WCAG 1.4.3 | Method and status pills lost contrast on selected rows (2.8:1) | The tint blended with whatever was behind it | Tint is blended over `surface` |
| High | WCAG 1.4.11 | Field borders were 1.4–2.8:1 | Field edges hard to see | `input-border` token on every field |
| High | WCAG 2.4.3 | Closing a dialog dropped keyboard focus to the page | Keyboard users lost their place | The shared dialog returns focus to its opener, or to the menu button |
| High | WCAG 2.5.8 | Tab close was 18 px and banner dismiss 20 px | Easy to miss | Shared `IconButton`, never under 24 px |
| High | M3 snackbar | Error messages vanished after 4 s | Often the only feedback | Errors stay until dismissed; others pause on hover and focus |
| Medium | M3 states | No pressed state; hover was improvised per file | Controls felt inconsistent | One `state-layer` utility: hover 8%, focus and pressed 10% |
| Medium | M3 components | Bare checkboxes stood in for switches; mixed checkbox sizes | On/off settings were unclear | Shared `Switch` (52 × 32) and `Checkbox` (18 px) |
| Medium | WCAG 4.1.2 | Progress bars had no names | Silent for screen readers | `Progress` requires a label |
| Medium | UX | Dialogs had no maximum height | Actions could leave a small window | Content scrolls, title and actions stay |
| Low | M3 type | Heading sizes were off the type scale | Uneven hierarchy | Type role tokens |

### Screens

| Screen | Severity | Kind | Problem | Solution |
| --- | --- | --- | --- | --- |
| Collection overview | High | UX | "New request" was always disabled and rows did not open | Both work |
| Request tabs | High | UX | A native scrollbar squeezed the tabs | Hidden scrollbar; the active tab scrolls into view |
| Request tabs | Medium | WCAG 1.3.1 | Close buttons broke the tab list structure | Valid structure, arrow keys move between tabs |
| Request screen | Medium | WCAG 2.4.6 | No level-one heading | Added for assistive technology |
| Request, environment tables | Medium | WCAG 2.4.6 | Every row said "Key", "Value", "Delete" | Names include the row or key |
| Environments | High | UX | Choosing another environment discarded edits silently | Asks first, also when leaving the section |
| Environment menu | Medium | UX | The current choice was not marked | Check mark |
| Settings | Medium | WCAG 3.3.1 | Errors only in a snackbar, typed value reset | Error under the field, value kept |
| Projects, teams | Medium | UX | Removing a person or team was immediate | Asks first, as organization members already did |
| Menus | Medium | UX | Several Delete items looked ordinary | Error colour |
| Navigation rail | Low | UX | "Environments" was cut off below 1100 px | Rail is 88 px there |
| MCP Lab | Medium | WCAG 3.3.1 | Form errors were not linked to their fields | Linked errors |
| MCP Lab | Low | UX | The placeholder `node` looked like a typed value | "Example: node" |
| Import | Low | UX | A needless scrollbar | Removed |

Welcome, sign-in, account, audit log and pipelines had only component-level problems.

## 3. Material 3 compliance

| Area | Result |
| --- | --- |
| Colour | Generated roles, unchanged. Orange seed kept |
| Type | M3 scale from label small to headline large |
| Shape | Pill buttons, 28 px dialogs. Fields stay at 12 px (brand) |
| Elevation | Level 2 menus, level 3 dialogs and snackbars |
| States | Hover 8%, focus and pressed 10%, disabled 38% content on 12% container |
| Motion | 120 ms feedback, 400 ms pages, 300 ms dialogs, 150 ms dialog exit, from [motion.md](motion.md#tauri-app); off with reduced motion |

Deliberate deviations:

- **Target size.** M3 asks for 48 px. This is a dense, mouse-first tool: 40 px controls, 32 px in dense
  rows, at least 24 px (WCAG AA). Targets grow to 48 px on touch (`pointer: coarse`).
- **Text on a state layer.** Primary text turns slightly stronger there, because plain primary would
  fall under 4.5:1. Filled buttons darken instead of lightening for the same reason.
- **Snackbar.** 480 px wide on `surface-highest`, from the reference theme.

## 4. Implemented improvements

- **Tokens** (`src/styles/material.css`): type roles, elevation, motion, state layer, pill tint, scrollbars.
  The generated `tokens.css` is untouched.
- **New shared parts** (`src/components/`): buttons, `IconButton`, `Checkbox`, `Progress`, tabs, `StateView`
  (empty, error, loading), `TextField`, `SelectField`, list rows, separators, copy with feedback.
- **Reworked**: dialog, confirmation, menu, switch, segmented control, tooltip, banner, avatar, pills,
  snackbar, code view.
- **Removed**: the unused `Placeholder`.
- **Behaviour changes approved with the plan**: the three "asks first" rows above, errors that stay, and
  the working collection overview.

No dependency was added. Requests, storage, permissions and sync logic were not changed. One older bug
was fixed afterwards: deleting the selected environment, here or by a teammate, now clears the selection, so
pipelines no longer stay blocked.

## 5. Accessibility findings

- **Automated**: axe with WCAG 2.2 A and AA finds nothing on the five sections, five request tabs and four
  main dialogs in both themes (`migration/spikes/e2e/a11y-e2e.mjs`). A wider one-off run also covered
  organization, pipeline and MCP states, field errors and sign-in.
- **Contrast**: `src/styles/contrast.test.ts` checks text at 4.5:1 and borders at 3:1 in both themes, so a
  token change that breaks them fails the tests.
- **Keyboard**: every Tab stop in the five sections showed a focus ring. In fifteen dialogs and menus, Esc
  closed them and focus went back to the opener. The MCP pane separator moves with the arrow keys.
- **Not automated**: whether announcements make sense when heard. No screen reader was used.

## 6. Remaining issues

| Issue | Why it remains |
| --- | --- |
| Switching project while an environment is selected leaves pipelines there blocked ("Selected environment is missing or inaccessible") until one is chosen | Found by reading the code. Whether to clear or remember the choice per project is a product decision |
| Unsaved environment edits are not guarded on project switch, sign-out or window close | Needs changes to those flows |
| MCP Lab switches views with a segmented button, where M3 suggests tabs | A navigation change, better decided on its own |
| axe reports four rules while a menu is open | Radix hides the page behind an open menu; the state ends with the menu. Same before the change |
| Pane separators are 4 px wide | They also work from the keyboard |
| Native select lists keep the system's popup look | Replacing them adds risk for little gain |

Not verified: screen readers, macOS, Linux, touch input, a real GitHub sign-in, the system file dialogs,
and the "Finish or cancel the open pipeline editor" message.

## 7. Validation results

| Check | Result |
| --- | --- |
| `npm run typecheck`, `npm run build` | Pass |
| `npm run lint` | No errors; warnings remain, mostly in tests |
| `npm test` | 423 passed, 15 skipped (they need a Supabase configuration) |
| End-to-end scripts in the real window | 13 pass: accessibility, requests, content, import, organization, 3 pipeline, 5 MCP Lab. `pipeline-run` and `mcp-monitor` ran before the dialog focus fix, the others after it |

New tests cover contrast, snackbars, dialog focus, tab keys, the collection overview, the discard guard and
the removal confirmations. The end-to-end scripts were updated for the new field names, and
`pipeline-steps-e2e.mjs` for the app's current folder: its window-close step still looked for the old one.
