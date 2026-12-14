# Change log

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
