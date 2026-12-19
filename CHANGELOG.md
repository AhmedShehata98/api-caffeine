# Change log

## [v2.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v2.0) · 2026-12-19

### Breaking changes

- Sign-in is now required, and guest mode is removed. Guests from older versions
  can sign up with GitHub or email and keep their work.
- v2.0 needs the new database schema. Self-hosted Supabase projects must apply
  the migrations together with the app update; older app versions do not work
  with the new schema.

### Accounts

- Sign up and log in with GitHub, or with email and password.
- Confirm an email or reset a password with a 6-digit code typed in the app.
- Add a full name and an optional picture, shown in the Account dialog.

### Team collaboration

- Work in personal or company organizations with teams, projects and roles.
- Invite people with a link, and see who is online in a project.
- See changes to collections, requests, environments and pipelines live. When a
  request save conflicts, load the other version or overwrite it.
- Review an audit log that records field names only and keeps 90 days.
- Secret values stay on each device. A request that needs a missing secret is
  not sent.

### Request tabs

- Switching organization or project closes the open tabs, and asks first when
  edits would be lost.
- Deleting a collection or request closes its tabs, also when a teammate
  deletes it.

See the [collaboration checklist](docs/features/collaboration/e2e-checklist.md)
and the [hosted Supabase settings](README.md#github-sign-in-optional).

## [v1.31.2](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v1.31.2) · 2026-12-14

### Desktop motion and accessibility

- Navigate between screens, expand collections, and open or close request tabs
  with shorter transitions that respect system accessibility preferences.
- Reset a split pane smoothly and interrupt the reset by dragging the divider.
- See sending and cancellation controls immediately. Fast requests skip the
  progress indicator, and response status updates keep large editors in place.
- Improve contrast, layout and keyboard feedback across dark and light themes.

See the [desktop motion guide](docs/design/motion.md) for Windows profiling
results and remaining high-refresh display checks.

## [v1.31.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v1.31.0) · 2026-12-13

### Pipelines

- Inspect a step in Config, Inputs, Outputs, Tests, or Advanced. Select a
  preflight issue to jump to the affected control.
- Search response fields from a schema or a masked sample. Copy a reference
  without copying response values, or edit a binding directly in an override.
- Check URL overrides and missing environment values before a run. Review
  body format, invalid JSON, and repeated query parameters in request diagnostics.
- Keep unsaved drafts when navigating between screens. Pending edits now
  trigger recovery prompts during desktop close, sign-out, and account changes.
- Navigate step results with the keyboard. The console loads menu rows on
  demand and defers long previews until they scroll into view.

See the [pipeline guide](docs/features/pipelines/README.md) for a walkthrough
and shortcuts. The [implementation log](docs/features/pipelines/IMPLEMENTATION_PROGRESS.md)
includes Windows measurements and outstanding desktop checks.
