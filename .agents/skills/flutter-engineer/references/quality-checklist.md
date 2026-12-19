# Quality checklist

Use applicable checks; mark pass, fail, not run or not applicable with evidence. A checklist is not evidence by itself.

- Requirements and scope traced; material decisions approved; architecture and UX preserved.
- Target platform compatibility and plugin support verified; unsupported targets disclosed.
- Widget lifecycle, async races, subscription cleanup, navigation and state ownership reviewed.
- Loading, empty, error, permission, offline and recovery flows covered where relevant.
- Responsive constraints, semantics, text scaling, keyboard/focus, touch/mouse, RTL and contrast considered.
- API validation, authorization boundary, token storage, deep links, sensitive logs and secrets reviewed.
- Storage/migration and offline conflict policy tested when applicable.
- Formatting, analyzer, unit/widget/integration checks run where feasible; no fabricated pass.
- Performance claims based on relevant measurement conditions; avoid premature optimization.
- Native permissions, toolchains, artifacts, signing, versioning, upgrade and recovery verified for release scope.
- Report blockers, untested platforms, actual modifications and next owner. Never publish without authorization.
