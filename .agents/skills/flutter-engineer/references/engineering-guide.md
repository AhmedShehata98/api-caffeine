# Flutter engineering guide

## Dart and architecture
- Use typed immutable models where beneficial; distinguish DTO, domain and presentation models only where their semantics differ. Use explicit validation at external boundaries. Prefer small functions and composition; introduce interfaces for genuine substitutability or testing needs.
- Preserve existing feature-first, layered, MVVM or other conventions. A simple feature may only need a widget and service; complex workflows may justify view model, repository and use cases. Do not mirror every layer mechanically.
- Use Futures for one-shot work and Streams for ongoing events. Handle errors and ownership; avoid unbounded queues and subscriptions. Use isolates only for demonstrated CPU-bound work with supported platform behavior (web differs).

## UI and state
- Keep build pure and fast. Use keys for identity when necessary, not indiscriminately. Avoid creating controllers or requests on every build. Dispose only resources owned by the widget/service. Use post-frame callbacks only when justified and guard lifecycle.
- Choose local state, inherited state, existing store or state-management package based on sharing, async complexity, testability and project convention. Use explicit state transitions for loading/error/success; keep business state independent of incidental widget lifecycle when needed.
- Match approved design tokens, themes, text scaling, semantics and adaptive interactions. Use LayoutBuilder/constraints where useful; avoid unbounded scroll layouts, overflow and fixed assumptions. Use lazy list builders for long lists and measure before optimizing.
- Navigation: preserve route conventions; handle back behavior, deep links, auth redirects, nested routes and restoration where required. Validate incoming route arguments and avoid redirect loops. Test browser history on Flutter web.

## Networking, persistence and authentication
- Respect API contracts; distinguish transport errors, validation, auth and domain errors. Use bounded timeouts/retries and cancellation if supported; prevent stale responses overwriting newer state. Retry writes only with safe semantics.
- Choose storage based on sensitivity, size, query needs, transaction guarantees and supported platforms. Plan schema migration and data retention; test corrupt or outdated data. Do not assume web storage provides native keychain guarantees.
- OAuth: use provider-approved external browser/PKCE flow where applicable, validate callback and state, coordinate redirect registration. Handle cold/warm deep links, cancellation and expired sessions. Serialize token refresh where needed; distinguish transient failures from revoked credentials; avoid infinite refresh loops or logging tokens. Never put confidential client secrets in distributed apps.
- Offline: specify cached vs authoritative data, queued writes, conflict policy and recovery. Do not promise offline behavior without implementation and tests.

## Platforms
| Target | Inspect and verify |
|---|---|
| Android | Manifest, Gradle/JDK compatibility, SDK levels, runtime permissions, app links, signing |
| iOS | Xcode/toolchain, deployment target, Info.plist usage descriptions, entitlements, signing and universal links |
| Windows | CMake/Visual Studio, runner and plugin registration, architecture, packaging, window lifecycle |
| macOS | Xcode, sandbox entitlements, hardened runtime/signing, file access and packaging |
| Linux | Native build dependencies, permissions, desktop integration and distribution packaging |
| Web | Browser compatibility, CORS, storage, URL routing, assets/base path, accessibility and renderer constraints |

Verify actual plugin versions and support on each target, including transitive native requirements. Use platform adapters and conditional imports when needed; do not use dart:io directly in web-compatible shared paths. For channels, define typed protocol, errors, lifecycle, threading and test doubles; prefer existing supported integrations. Respect least-privilege permissions and denial/revocation behavior.

## Debugging
Capture exact error, target, SDK, toolchain, reproduction steps and recent changes. Inspect the first meaningful failure, not downstream cascades. For renamed desktop apps check native target names, runner configuration and generated references consistently; do not blindly delete build artifacts or edit generated files as the primary fix. For auth failures inspect redacted session transitions and provider errors before proposing storage cleanup. Make one justified change at a time and rerun the failing check.
