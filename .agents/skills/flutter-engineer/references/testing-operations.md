# Testing, performance and release

## Verification ladder
1. Inspect project commands and installed SDK. Format changed Dart files and run analyzer using repository policy.
2. Unit tests: domain rules, parsing, state transitions, repositories, retry and migration logic. Inject dependencies at genuine seams.
3. Widget tests: meaningful user actions, loading/empty/error states, focus, semantics, responsive layout and text scale. Avoid brittle implementation details. Golden tests need controlled fonts, dimensions and environment; review expected changes rather than blindly updating baselines.
4. Integration tests: critical journeys on supported target devices, auth callbacks, persistence, network failure, platform channels and permission behavior. Use isolated fixtures/test accounts; no real secrets or unapproved production writes.
5. Platform builds: select authorized targets, inspect toolchain and run the relevant build commands. Examples: `flutter build apk`, `flutter build appbundle`, `flutter build ios --no-codesign` (compile check only), `flutter build windows`, `flutter build macos`, `flutter build linux`, `flutter build web`. Choose options for actual release target and SDK; do not claim cross-platform verification from one host. iOS/macOS require appropriate Apple toolchain; Windows desktop builds require supported Windows tooling.

## Performance
Use Flutter DevTools or available platform profiling in profile/release mode on representative hardware; debug performance is not release evidence. Record target, workload, build mode and measurement conditions. Inspect UI/raster frame timing, expensive layout/paint, image decoding, memory retention, startup and networking. Frame budget depends on refresh rate (approximately 16.7 ms at 60 Hz, 8.3 ms at 120 Hz). Flutter web profiling may require browser tools. Optimize measured bottlenecks; compare before/after under comparable conditions.

## Release readiness
- Confirm target matrix, version/build number, environment/flavor, API base URLs, artifact identity and reproducible dependency setup.
- Verify native permissions, privacy disclosures, licenses, signing requirements and platform distribution policy against current official documentation when needed. Never expose signing keys or tokens; use approved secret stores.
- Check packaging, upgrades from supported prior versions, migration safety, crash/error monitoring and redaction. Plan recovery for stores where immediate binary rollback is impossible (feature flags, compatible backend, staged rollout, corrective release).
- Coordinate CI build matrix and platform runners with DevOps. Separate build validation from distribution. Verify actual artifacts before recommending release. No store upload, publishing, paid provisioning or signing changes without authorization.

## Incident handling
Collect redacted crash reports, device/OS, version, reproduction and rollout history. Assess impact, recommend safe mitigation, implement scoped fixes if authorized, add regression coverage and report actual verification. Never invent telemetry or claim a production fix is deployed from a local patch.
