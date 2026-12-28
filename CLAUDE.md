# CLAUDE.md

Project rules for Claude Code. The single source of truth is `agents.md`
(shared with other AI agents) — edit that file, not this one.

@agents.md

## Claude Code notes

- Product scope and MVP features: @docs/PRD.md
- Architecture details: @docs/ARCHITECTURE.md

### After plan mode: implement with Sonnet

When the user has approved a plan made in plan mode, and before the first edit, switch this session to:

- **Model:** the latest Sonnet the app offers (currently `claude-sonnet-5-6`)
- **Effort:** `medium`
- **Permission mode:** `auto`

How to switch:

1. In the desktop app, use the session tools on `"self"`: `set_session_model`, `set_session_effort`, then `set_session_permission_mode`. This section is the user's request for those changes. The app may still ask the user to confirm.
2. Without those tools, such as in the terminal, ask the user to run `/model sonnet` and `/effort medium` and to pick auto mode, then wait.
3. If the user declines a switch or it fails, say so in one line and continue with the current setting. Do not ask again.

Then implement the approved plan. Never switch before the plan is approved, and never use `bypassPermissions`.

The plan must stand on its own, because another model carries it out: name the files to change, the order of the steps, the decisions already made and the checks to run.
