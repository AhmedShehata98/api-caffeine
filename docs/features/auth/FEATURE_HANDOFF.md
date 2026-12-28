# Feature Handoff: Accounts (user profile, required sign-in, email and password)

- Feature ID: not assigned
- Stage: testing
- State: in-progress
- Updated: 2026-12-28
- Next responsible role: suggested: reviewer / QA for the manual Windows check

## Objective and scope

- Objective: every user has an email, a full name and an optional picture, and signs in on a redesigned full-screen page.
- In scope: GitHub or email and password; 6-digit codes for email confirmation and password reset; optional picture at sign-up; in-place upgrade of guest sessions left by older versions; Account dialog.
- Out of scope: editing the profile after sign-up; merging guest data into an existing account.

Requirements: [docs/PRD.md](../../PRD.md) §5.8.

## Decisions and constraints

| Decision | Status | Source / rationale |
| --- | --- | --- |
| Rename `users.name` to `full_name`; `avatar_url` stays optional | confirmed | user answer, 2026-12-19 |
| GitHub and email/password | confirmed | user answer, 2026-12-19 |
| Full-screen sign-in is required; guest mode removed | confirmed | user answer, 2026-12-19; replaces PRD Q1 and plan decision D1 |
| Codes typed in the app instead of email links | confirmed | approved plan; works when the email is opened on another device |
| Only database triggers write `public.users` | confirmed | approved plan; a user could write any email into their own profile |
| A failed picture upload never blocks sign-up | confirmed | approved plan |
| Email and password ships disabled as "coming soon" in v2.0, until SMTP is set up | confirmed | user answer, 2026-12-19; `emailSignInEnabledProvider` |
| Email and password is on by default, and sign-up skips the emailed code. Replaces the row above | confirmed | user request, 2026-12-28; `VITE_EMAIL_SIGN_IN`, `enable_confirmations` |
| Log in / sign up design | confirmed | user answer, 2026-12-19 ("Build the screens") |
| A stored guest starts on sign up; logging in to another account warns first, also when the app cannot tell whether there is work to lose | implementation choice | avoids silent data loss |

## Technical context

- Database: `supabase/migrations/20261219000000_user_profiles.sql`, its rollback, the public `avatars` bucket, `supabase/templates/`, `supabase/config.toml`. See [DATA_MODEL.md](../../DATA_MODEL.md).
- UI: `lib/modules/auth/screens/auth_screen.dart` (all steps), `lib/app/shell/session_gate.dart` (sign-in screen or app, link listeners, cleanup on sign-out), `widgets/account_dialog.dart`.
- App: `lib/modules/auth/` (repository, `services/auth_validators.dart`, `SessionNotifier` in `providers/auth_providers.dart`).
- `SessionNotifier` holds session changes during multi-step flows, so a reset code does not open the app before the new password is saved.
- Integration tests read codes from the local mail server through `test/integration/support/local_account.dart`.

## Progress and verification

- Done: migration and rollback, auth data layer and session logic, sign-in screen, session gate, Account dialog and avatar, member queries, held invitation links, docs.
- Observed 2026-12-19 on the local stack: `supabase test db` 331 passed; rollback and re-apply passed in one rolled-back transaction; auth unit tests and pipeline screen tests passed.
- Rendered every sign-in step at 1280x800 and 1024x640, dark and light: `test/app/design_audit/goldens/13_*.png`.
- Full `flutter test`: 1135 passed, 62 skipped (opt-in captures and integration tests). `dart analyze lib test`: clean.
- Local stack restarted with the new auth settings (data kept): `supabase test db` 331 passed; `flutter test test/integration` passed, including the new `auth_repository_test.dart` (sign-up, wrong code, unconfirmed log in, registered email, password reset, resend, picture upload) in the app's PKCE mode.
- One-off check, not kept as a test because it edits `auth.users`: an account turned into an old guest kept its id and project after upgrading by email.
- Not run: the Windows app by hand, and GitHub sign-in.

## Risks and blockers

- Hosted Supabase needs the same auth settings, with "Confirm email" off. Password reset also needs its own SMTP server and the email templates.
- Without confirmation anyone can register an address they do not own. Supabase links a later GitHub sign-in with that address to the same account, so whoever registered it first keeps access.
- The migration and the new app version must be released together: older versions read `users.name`.

## Next steps

1. Check the Windows app by hand at 1024x640, dark and light, including GitHub sign-in.
2. Configure hosted Supabase and release the migration with the app (owner decision).

## Canonical references

- [PRD.md](../../PRD.md) §5.8, [DATA_MODEL.md](../../DATA_MODEL.md), [ARCHITECTURE.md](../../ARCHITECTURE.md)
- Designs: [stitch-mvp-progress.md](../../design/stitch-mvp-progress.md), "Sign-in screens"
