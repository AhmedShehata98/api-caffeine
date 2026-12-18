# Team collaboration — end-to-end checklist

_Verified 2026-12-18 on the local Supabase stack only (never production)._

Run it again with:

```powershell
supabase db reset
supabase test db
flutter test test/integration --dart-define=SUPABASE_URL=http://127.0.0.1:54321 --dart-define=SUPABASE_ANON_KEY=<anon key from supabase status>
flutter analyze
flutter test
powershell -File supabase/verification/rehearse_upgrade.ps1   # then: supabase db reset
```

Results: pgTAP 314/314 · integration 12 passed · `flutter test` 1097 passed, 62 skipped · analyze clean · upgrade rehearsal passed (all counts equal, no secret values on the server).

## Rules and the test that proves each

| Rule                                                        | Proof                                                                              |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Roles: org owner/admin/member, team lead/member, project editor/viewer | `collaboration_rls`, `collaboration_rpcs` (pgTAP)                       |
| Effective project role is the highest of direct and team    | `collaboration_rls` ("Direct viewer + team editor resolves to editor")             |
| Org owner/admin reach every project; team role alone grants nothing | `collaboration_rls`                                                        |
| Viewers read but cannot write; cannot see the audit log     | `collaboration_rls`; integration "roles decide…"; UI: `collaboration_ui_test`      |
| No access across organizations (read, insert, update, delete) | `collaboration_rls` (every table)                                                |
| Personal org: no members, teams or invites; cannot be deleted | `collaboration_rpcs`                                                             |
| One-way convert to company, owner only                      | `collaboration_rpcs`                                                               |
| Soft delete needs the exact name, owner only; restore within 30 days; purge after | `collaboration_rpcs`; integration end-to-end                              |
| Ownership transfer: previous owner becomes admin            | `collaboration_rpcs`; integration end-to-end                                       |
| Invitations: hashed token, expiry 1–30 days, GitHub users only, no reuse | `collaboration_rpcs`; integration end-to-end; `invite_link_test`      |
| "Invitation expired" / "Invitation already used" in the app | `invite_link_test` (`invitationProblem`, `invitationFailureMessage`)               |
| "Permission denied for this action", no raw SQL or row data | `supabase_failure_mapper_test`; integration end-to-end                             |
| Audit log append-only, field names only, 90-day purge       | `collaboration_rpcs` ("No header, token, URL or body value reaches audit metadata") |
| Optimistic concurrency and the conflict dialog              | integration "stale version…"; `collaboration_ui_test` (dialog choices)             |
| Secrets never reach Supabase, logs or audit                 | integration "secret variables never leave the device"; DB CHECK constraint         |
| "Request requires a secret that is not set on this device"  | `missing_secret_check_test`; `collaboration_ui_test`                               |
| Realtime reaches only users with access                     | integration "realtime delivers inserts only to users with access"                  |
| Removal: redirect, "You were removed from this project", drafts kept | `collaboration_ui_test`; `request_draft_recovery_test`                    |
| "Your role changed to Viewer" banner                        | `collaboration_ui_test`                                                            |
| Data upgrade keeps every row                                | `rehearse_upgrade.ps1`                                                             |

## Defects found in this phase

1. **Raw RLS text reached the UI.** A denied table write showed `new row violates row-level security policy…`, and Postgres can quote the rejected row in its detail. The mapper now accepts a `detail` only when it is a snake_case RPC code.
2. **Silent success on a used link.** A member removed from a project could re-accept their own used link and be told it worked, with no access. Migration `20261218040000_collaboration_accept_idempotency.sql` makes the repeat accept succeed only while the granted access still exists (rollback and pgTAP test included).
3. **Server wording.** Accept failures showed the server's sentence instead of the spec's short messages; the Join dialog now maps the error codes.
4. **Wrong status name** in a model comment: the server returns `valid`, not `pending`.

## Not covered by automated tests (do by hand)

- The `api-caffeine://invite/<token>` link opened from the OS on Windows, macOS and Linux (needs the protocol registered in the installer).
- Two running app windows (two users): live role change, removal and presence avatars.
- The new screens in a running app, in dark and light themes.
- The audit log and project-access Stitch designs: the audit screen had not landed when the audit panel was built.

## Known gaps

- Pipelines and MCP Lab are not gated for viewers in the UI; the server rejects their writes.
- MCP servers are not live over realtime and have no version check.
- Only request saves use the conflict dialog; renaming a collection or environment shows a message.
- Presence shows name and initial only (no avatar URL, no "open request").
