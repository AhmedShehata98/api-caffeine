// Writes migration/fixtures/mind_map.json from the running Dart code. Run:
//   flutter test test/migration/slice5e_mindmap_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/requests/services/response_mind_map.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('write mind map fixtures', () async {
    String nest(int n) => '${'[' * n}1${']' * n}';
    final bodies = <String>[
      '{}', '[]', '1', '"x"', 'null', 'true', '-0', '1.5', '1e3', '1e21', '1e-7', '12345678901234567890', '[1,2,3]',
      '{"a":1,"b":[true,null,"x",{"c":2.5}],"d":{"e":{}},"f":[]}',
      '{"a":1,"a":2,"b":3}', '{"é😀":"ü","k\\u0041":"\\n\\t"}', '{"s":"line1\\nline2","u":"\\ud83d\\ude00"}',
      '  [1]  ', '{', '[1,', '{"a":}', 'nope', '', '{"a":1} x',
      '[[],[[]],{"a":[]}]', '{"a":{"b":{"c":{"d":1}}}}',
      nest(63), nest(64), nest(65),
      '[${List.filled(999, '1').join(',')}]', '[${List.filled(1000, '1').join(',')}]', '[${List.filled(1001, '1').join(',')}]',
      '{"a":[${List.filled(500, '{"x":1}').join(',')}]}',
      '{"x":"${'y' * 300}"}',
    ];
    final cases = <Map<String, Object?>>[];
    for (final body in bodies) {
      final map = await buildResponseMindMap(body, utf8.encode(body).length);
      cases.add({
        'body': body,
        'unavailable': map.unavailableReason,
        'nodes': [
          for (final n in map.nodes)
            {'id': n.id, 'parentId': n.parentId, 'label': n.label, 'value': n.value, 'isScalar': n.isScalar, 'children': n.children},
        ],
      });
    }
    final big = await buildResponseMindMap('[1]', 300 * 1024);
    final couldBe = <String, bool>{
      for (final s in ['{', '[', '-1', '0', 't', 'f', 'n', 'x', '', '  {', '\n[', '"s"', '9'])
        s: couldBeJson(s),
    };
    File('migration/fixtures/mind_map.json').writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({
        'cases': cases,
        'tooBig': big.unavailableReason,
        'couldBeJson': couldBe,
      }),
    );
    expect(cases.length, greaterThan(30));
  });
}
