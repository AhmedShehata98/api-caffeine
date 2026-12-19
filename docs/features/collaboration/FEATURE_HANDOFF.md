# Feature Handoff: Team collaboration (organizations, teams, projects, audit log, realtime)

- Feature ID: not assigned
- Stage: review
- State: ready-for-handoff
- Updated: 2026-12-19
- Next responsible role: suggested: reviewer / QA for manual checks, then the PR owner to merge

## Objective and scope

- Objective: let people work together in one organization with clear roles, an audit trail and live updates, with secret values never leaving a device.
- In scope (built):
  - Organizations (personal / company), teams, projects, roles, invitation links, soft delete with 30-day restore, ownership transfer.
  - Append-only audit log (field names only, 90 days).
  - Optimistic concurrency with a conflict dialog, realtime updates and presence.
  - Viewer gating, role-change and removal handling with local draft recovery.
  - A block on sending requests that use a secret not set on this device.
  - Rename of workspaces to projects.
- Out of scope (per the original spec): email/password, email invitations, org-wide projects, moving items between projects, realtime-only features beyond those listed.

## Requirements and acceptance criteria

Requirements: [docs/PRD.md](../../PRD.md) §5.10. The full rule-by-rule proof is in [e2e-checklist.md](e2e-checklist.md).

- [x] Roles and effective project role, no cross-organization access: pgTAP 314/314.
- [x] Invitation lifecycle, soft delete / restore, ownership transfer: pgTAP and integration end-to-end test.
- [x] Audit log has no values, append-only, 90-day purge: pgTAP.
- [x] Secrets never reach the server: integration test plus a DB CHECK constraint.
- [x] Data upgrade keeps every row: `supabase/verification/rehearse_upgrade.ps1` passed.
- [x] Spec messages ("Invitation expired", "Invitation already used", "Permission denied for this action", conflict dialog, "You were removed from this project", "Your role changed to Viewer", missing-secret message): unit and widget tests.
- [ ] Invite link opened from the OS (Windows/macOS/Linux): not tested by hand.
- [ ] Two running app windows (live role change, removal, presence): not tested by hand.
- [ ] New screens checked in a running app, dark and light: not done.

## Decisions and constraints

| Decision | Status | Source / rationale |
| --- | --- | --- |
| Rename workspace to project; keep "My Workspace" as the default project name | confirmed | user answer in Phase 1 |
| Environments normalized to `env_vars` rows | confirmed | user answer in Phase 1 |
| Invitations by deep link plus paste dialog; `app_links` added | confirmed | user answer in Phase 1 |
| Secret values stay on the device; server holds an empty value (CHECK constraint) | confirmed | spec; [DATA_MODEL.md](../../DATA_MODEL.md) |
| Delete events are unfiltered in realtime; the client ignores ids it does not hold; default replica identity kept | confirmed | Phase 5 |
| A used link is idempotent only while the access it granted still exists | confirmed | migration `20261218040000`, found by the end-to-end test |
| `lib/core/ui/theme/` wins over Stitch colors (Stitch drifted to teal) | confirmed | [agents.md](../../../agents.md) UI rules |
| Switching organization or project closes all request tabs and asks first when edits would be lost | confirmed | user answer, 2026-12-19 |
| Deleting a collection or request (also by a teammate) closes its tabs and discards unsaved edits | confirmed | user answer, 2026-12-19 |
| No release on merge: releases run only on `v*` tags | confirmed by user | `.github/workflows/build-desktop.yml` |

## Technical context and dependencies

- Migrations (new, with rollbacks in `supabase/rollback/`): `supabase/migrations/20261218000000` schema, `…010000` RPCs, `…020000` backfill, `…030000` realtime, `…040000` accept-idempotency.
- Modules: `lib/modules/organization/`, `team/`, `project/` (replaces `workspaces/`), `audit/`; realtime in `lib/core/realtime/`; shared widgets `notice_banner`, `person_avatar`, `role_pill`, `section_card`, `conflict_dialog` in `lib/core/ui/widgets/`; the screen is `lib/app/screens/organization_screen.dart`.
- Failures: `PermissionFailure`, `ConflictFailure`, `MissingSecretFailure`; `StorageFailure.reason`. The mapper trusts a database `details` only when it is a snake_case RPC code.
- New dependency: `app_links`. The `api-caffeine://invite/<token>` protocol still has to be registered per platform installer.
- Tests: `supabase/tests/*.test.sql`, `test/integration/collaboration_test.dart`, `test/app/collaboration/`, `test/modules/{organization,audit,requests,project}/`.
- Local stack only for verification; the remote project `lbrfmppzcqjuabgmxikm` was never touched. Seed users `dev@` (owner) and `dev2@` (viewer), password `password123`, are local-only.

## Progress and verification

- Completed: all seven phases (read, schema, RPCs/audit, data migration, realtime and data layer, UI redone from Stitch designs, end-to-end). Committed on `develop` as `af08d0f`, `edd1c30`, `303ba34`; PR [#4](https://github.com/AhmedShehata98/api-caffeine/pull/4) is open (ready for review, base `main`), Auto-fix on.
- Verification (observed 2026-12-18, local stack): `supabase test db` 314/314; `flutter test test/integration` 12 passed; `flutter test` 1097 passed, 62 skipped; `flutter analyze` clean; upgrade rehearsal passed. The PR has no CI checks reporting; no CI runs the test suites.
- Verification of the tab-closing change (observed 2026-12-19): full `flutter test` 1104 passed, 62 skipped, 1 failed (the 5 MB response timing check in `http_end_to_end_test.dart`, 27.6 s against a 20 s limit under full-suite load; passes alone in about 12 s); `flutter analyze` clean. Checked by hand in the Windows debug app on the local stack: project switch (Cancel keeps tabs, Discard closes them), deleting a request with an edited tab, deleting a collection with a new tab aimed at it. Organization switch and a teammate's delete are covered by automated tests only.
- Remaining: items in "Risks" and "Next steps" below.

## Risks, blockers and open questions

- **Unverified by hand:** OS invite links, two live windows, and the UI in a running app. Automated tests use fakes for these.
- **Viewer gating is partial:** collections, requests, environments and sidebar are gated. Pipelines and MCP Lab are not gated in the UI (the server rejects writes with a permission error).
- **MCP servers** are not on realtime and have no `version` check (deferred from Phase 5).
- **Conflict dialog** only covers request saves; renaming a collection or environment shows a plain message, and environment variable saves are last-write-wins.
- **Design gaps:** the Stitch audit-log / project-access screen had not landed when built (it may still arrive); Teams and Projects panels and the project-access dialog were not restyled; dialogs lack the design's close X.
- **Presence** shows name and initial only (no avatar URL, no open-request indicator).
- **Wording:** a few strings still read awkwardly after the rename (e.g. "Your guest project will not be carried over").
- **Formatting:** `dart format` was run on whole directories early on; only on files already modified by this work.
- **Pushing migrations** to the remote project (`supabase db push`) has not been done and is a separate, user-owned decision.

## Next steps

1. Review and merge PR #4 (reviewer). Merging does not release; do not push a `v*` tag unless a release is intended.
2. Before any remote `supabase db push`: re-run [e2e-checklist.md](e2e-checklist.md) commands and the upgrade rehearsal against a copy of production data, with a backup (owner decision).
3. Manual test pass: run two app windows against local Supabase (`supabase start`; `flutter run -d windows --dart-define=SUPABASE_URL=… --dart-define=SUPABASE_ANON_KEY=…`), covering invite, role change, removal, conflict, presence, dark and light.
4. Register the `api-caffeine://` protocol in the Windows/macOS/Linux builds and test an invite link opened from the OS.
5. Close the gating gaps: viewer controls for Pipelines and MCP Lab; realtime plus `version` for MCP servers; conflict dialog for collection / environment saves.
6. Restyle Teams, Projects and project-access to the Stitch design (check whether the audit / project-access screen landed in Stitch project `3561297165959721299`, then update [stitch-mvp-progress.md](../../design/stitch-mvp-progress.md), which does not list the new screens yet).
7. Add CI that runs `flutter analyze` and `flutter test` on pull requests (none exists today).

## Canonical references

- [docs/PRD.md](../../PRD.md) §5.10, [docs/DATA_MODEL.md](../../DATA_MODEL.md), [docs/ARCHITECTURE.md](../../ARCHITECTURE.md), [agents.md](../../../agents.md)
- [e2e-checklist.md](e2e-checklist.md): every rule with its test, how to re-run, defects found
- Stitch project `3561297165959721299` (dark design system `assets/1955584032106423519`); screens "Organization settings (Acme Corp)" `c18a1d62…` and "Team Collaboration Dialogs & Feedback Sheet" `542c8376…`
- [PR #4](https://github.com/AhmedShehata98/api-caffeine/pull/4)
- Related: [pipelines](../pipelines/README.md), [mcp-lab](../mcp-lab/feature-specification.md)

## Handoff history

- 2026-12-18: Phases 1–7 done on the local stack; PR #4 opened; Auto-fix enabled; user asked that merging to `main` must not release.
- 2026-12-19: handoff created.
- 2026-12-19: request tabs now close on delete and on organization / project switch; a new organization opens its own default project instead of keeping the old one.
