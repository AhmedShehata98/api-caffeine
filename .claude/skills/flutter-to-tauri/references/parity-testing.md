# Parity: fixtures and the checklist

Contents: fixtures from Dart · the Rust side · what to capture · PARITY.md · judging a difference

## Fixtures from Dart

The original code produces the expected values. A test file is a convenient host: it has the
package's dependencies and needs no window.

```dart
// test/migration/export_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

void exportCases(
  String path,
  Map<String, Object?> inputs,
  Object? Function(Object? input) run,
) {
  final cases = [
    for (final MapEntry(key: name, value: input) in inputs.entries)
      {'name': name, 'input': input, ..._observe(() => run(input))},
  ];
  File('migration/fixtures/$path.json')
    ..createSync(recursive: true)
    ..writeAsStringSync(const JsonEncoder.withIndent('  ').convert(cases));
}

Map<String, Object?> _observe(Object? Function() body) {
  try {
    return {'output': body()};
  } on Object catch (error) {
    return {'error': error.runtimeType.toString()};
  }
}

void main() {
  test('export slug fixtures', () {
    exportCases('core/slug', {
      'plain': 'My Request',
      'empty': '',
      'emoji': 'a😀b',
    }, (input) => slugify(input! as String)); // the real function from the app
  });
}
```

If the code returns the project's own `Result` or `Failure`, export its fields rather than the
runtime type name. Reuse inputs from the existing tests and add the awkward ones: empty, null,
very long, emoji, right-to-left text, negative numbers, invalid data.

Use made-up data. Fixtures get committed, so never capture real tokens, emails or customer
records. Fix or inject anything that changes per run (clock, ids, random) on both sides.

## The Rust side

```rust
// tauri/src-tauri/crates/core/tests/slug.rs
#[derive(serde::Deserialize)]
struct Case {
    name: String,
    input: String,
    output: Option<String>,
}

#[test]
fn slug_matches_dart() {
    let json = include_str!("../../../../../migration/fixtures/core/slug.json");
    let cases: Vec<Case> = serde_json::from_str(json).expect("valid fixture file");
    assert!(!cases.is_empty(), "fixture file has no cases");
    let failures: Vec<String> = cases
        .iter()
        .map(|case| (case, slugify(&case.input)))
        .filter(|(case, actual)| case.output.as_ref() != Some(actual))
        .map(|(case, actual)| format!("{}: expected {:?}, got {actual:?}", case.name, case.output))
        .collect();
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
```

Collecting all failures shows a pattern (every emoji case, every negative number) that the first
failure alone hides. Check once that the test can fail by breaking the port on purpose.

## What to capture

| Behaviour | How |
|---|---|
| Pure functions, parsers, validators | Fixtures as above |
| Outgoing HTTP | Point both apps at one local echo server; compare method, path, query, headers, body |
| Storage | Load files written by the Flutter app; compare the parsed result |
| Database writes | Compare rows in a local or disposable database, never production |
| Screens and flows | Drive both apps with the same steps; record what you saw |

Normalise only what must differ (timestamps, generated ids, user agent). Every rule you add can
hide a regression, so list the rules next to the fixtures.

## PARITY.md

One row per behaviour a user could notice. `scripts/parity.py` parses this exact header:

```markdown
| ID | Module | Behaviour | Source | Fate | Status | Evidence |
|---|---|---|---|---|---|---|
| REQ-04 | requests | Cancel stops an in-flight request | lib/.../send.dart:88 | keep | verified | cargo test cancel_stops; compared in both apps on Windows |
| SET-02 | settings | Theme follows the OS | lib/.../theme.dart:12 | change | todo | approved: user, 2026-01-10 - manual only in v1 |
```

- Fate: `?`, `keep`, `change`, `cut`, `defer`. Status: `todo`, `ported`, `verified`.
- `ported` means the code exists. `verified` means it was compared, and Evidence says how. Put the
  check before any `approved:` note.
- `change`, `cut` and `defer` need `approved:` with who and when. Only the user can approve.
- Split "screen works" into behaviours. A row that can be half true is too big.

## Judging a difference

A difference is a question. A regression: fix the port. An old bug: keep it, log it, ask. A
platform limit: propose `change` with the closest alternative. Never edit a fixture by hand to make
a test pass; regenerate it from Dart or record an approved change.
