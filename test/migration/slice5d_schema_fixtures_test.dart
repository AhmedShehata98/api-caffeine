// Writes migration/fixtures/schema_tests.json from the running Dart code. Run:
//   flutter test test/migration/slice5d_schema_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/requests/models/schema_test_result.dart';
import 'package:api_caffeine/modules/requests/services/response_json_location.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_validator.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, Object?> run(
  String schema,
  String body, {
  String method = 'GET',
  int status = 200,
  int? bodyBytes,
  bool validUtf8 = true,
}) {
  final bytes = bodyBytes ?? utf8.encode(body).length;
  final result = ResponseSchemaValidator().validate(
    schemaSource: schema,
    body: body,
    bodyBytes: bytes,
    validUtf8: validUtf8,
    method: method,
    statusCode: status,
  );
  return {
    'schema': schema,
    'body': body,
    'method': method,
    'status': status,
    'bodyBytes': bytes,
    'validUtf8': validUtf8,
    'result': {
      'status': result.status.name,
      'incomplete': result.incomplete,
      'issues': [
        for (final i in result.issues)
          {'path': i.path, 'anchor': i.anchor, 'condition': i.condition},
      ],
    },
  };
}

void main() {
  test('write schema fixtures', () {
    const draft = r'"$schema":"https://json-schema.org/draft/2020-12/schema"';
    final cases = <Map<String, Object?>>[];
    void add(String schema, String body, {String method = 'GET', int status = 200, int? bodyBytes, bool validUtf8 = true}) =>
        cases.add(run(schema, body, method: method, status: status, bodyBytes: bodyBytes, validUtf8: validUtf8));

    // Types.
    for (final t in ['null', 'boolean', 'object', 'array', 'number', 'integer', 'string']) {
      for (final v in ['null', 'true', '{}', '[]', '1', '1.5', '1.0', '1e2', '"x"', '-0', '1e309', '9223372036854775808', '9223372036854775807']) {
        add('{"type":"$t"}', v);
      }
    }
    add('{"type":["string","null"]}', 'null');
    add('{"type":["string","null"]}', '3');
    add('{"type":["integer","string"]}', '2.0');
    add('{"type":[]}', '1');
    add('{"type":["string","string"]}', '1');
    add('{"type":"nope"}', '1');
    add('{"type":1}', '1');
    add('{"type":["string",1]}', '1');
    // Booleans.
    add('true', '{"a":1}');
    add('false', '{"a":1}');
    add('{"properties":{"a":false}}', '{"a":1,"b":2}');
    add('{"properties":{"a":true}}', '{"a":1}');
    // Required and properties.
    add('{"required":["a","b"]}', '{"a":1}');
    add('{"required":["a","a"]}', '{"a":1}');
    add('{"required":"a"}', '{"a":1}');
    add('{"required":[1]}', '{"a":1}');
    add('{"required":["a"]}', '[1]');
    add('{"properties":{"a":{"type":"string"},"b":{"type":"integer"}},"required":["a"]}', '{"a":1,"b":"x"}');
    add('{"properties":{"a":{"type":"string"}}}', '{"a":"x","c":3}');
    add('{"properties":[]}', '{}');
    add('{"properties":{"a":1}}', '{}');
    add('{"properties":{"a b":{"type":"string"},"é":{"type":"string"},"1x":{"type":"string"}}}', '{"a b":1,"é":2,"1x":3}');
    // Additional properties and items.
    add('{"additionalProperties":{"type":"integer"}}', '{"a":1,"b":"x"}');
    add('{"additionalProperties":false}', '{"a":1}');
    add('{"properties":{"a":true},"additionalProperties":false}', '{"a":1,"b":2}');
    add('{"items":{"type":"integer"}}', '[1,"a",2,"b"]');
    add('{"items":false}', '[1]');
    add('{"items":true}', '[1]');
    add('{"items":{"properties":{"id":{"type":"integer"}},"required":["id"]}}', '[{"id":1},{"id":"x"},{}]');
    add('{"type":"array","items":{"type":"array","items":{"type":"string"}}}', '[["a",1],[2]]');
    // Refs and defs.
    add('{$draft,"\$defs":{"id":{"type":"integer"}},"properties":{"a":{"\$ref":"#/\$defs/id"}}}', '{"a":"x"}');
    add('{"\$defs":{"id":{"type":"integer"}},"properties":{"a":{"\$ref":"#/\$defs/id"}}}', '{"a":1}');
    add('{"\$defs":{"n":{"type":"string"}},"\$ref":"#/\$defs/n","type":"integer"}', '5');
    add('{"\$defs":{"n":true},"\$ref":"#/\$defs/n"}', '5');
    add('{"\$defs":{"n":false},"\$ref":"#/\$defs/n"}', '5');
    add('{"\$ref":"#/\$defs/missing"}', '5');
    add('{"\$ref":"#/properties/a"}', '5');
    add('{"\$ref":"other.json"}', '5');
    add('{"\$ref":1}', '5');
    add('{"\$defs":{"a":{"\$ref":"#/\$defs/a"}},"\$ref":"#/\$defs/a"}', '5');
    add('{"\$defs":{"a":{"\$ref":"#/\$defs/b"},"b":{"\$ref":"#/\$defs/a"}},"\$ref":"#/\$defs/a"}', '5');
    add('{"\$defs":{"a":{"properties":{"x":{"type":"string"}}}},"\$ref":"#/\$defs/a/properties/x"}', '5');
    add('{"\$defs":{"a":{"properties":{"x":{"type":"string"}}}},"\$ref":"#/\$defs/a/properties"}', '5');
    add('{"\$defs":{"a":{"items":{"type":"string"}}},"\$ref":"#/\$defs/a/items"}', '5');
    add('{"\$defs":{"a/b":{"type":"string"}},"\$ref":"#/\$defs/a~1b"}', '5');
    add('{"\$defs":{"a~b":{"type":"string"}},"\$ref":"#/\$defs/a~0b"}', '5');
    add('{"\$defs":{"a~b":{"type":"string"}},"\$ref":"#/\$defs/a~2b"}', '5');
    add('{"\$defs":{"a":{"type":"string"}},"\$ref":"#/\$defs/a~"}', '5');
    add('{"\$defs":{"a":{"type":"string"}},"\$ref":"#/\$defs"}', '5');
    add('{"\$defs":{"a":{"type":"string"}},"\$ref":"#/\$defs/a/"}', '5');
    add('{"\$defs":{"a":{"additionalProperties":{"type":"string"}}},"\$ref":"#/\$defs/a/additionalProperties"}', '5');
    add('{"\$defs":[],"type":"string"}', '"x"');
    // Keywords and schema key.
    add('{"minimum":1}', '5');
    add('{"enum":[1]}', '5');
    add('{"properties":{"a":{"\$schema":"https://json-schema.org/draft/2020-12/schema"}}}', '{"a":1}');
    add('{"\$schema":"http://json-schema.org/draft-07/schema#"}', '1');
    add('{$draft}', '1');
    add('{$draft,"type":"integer"}', '1');
    add('[]', '1');
    add('"x"', '1');
    add('null', '1');
    add('1', '1');
    add('', '1');
    add('{', '1');
    add('{"type":"string"} x', '1');
    add(' \n{"type":"string"}\t', '"x"');
    // Bodies.
    add('{"type":"object"}', '');
    add('{"type":"object"}', '', method: 'HEAD');
    add('{"type":"object"}', '', status: 204);
    add('{"type":"object"}', '', status: 205);
    add('{"type":"object"}', '', status: 304);
    add('{"type":"object"}', '', status: 200, method: 'POST');
    add('not a schema', '', status: 204);
    add('{"type":"object"}', '{bad');
    add('{"type":"object"}', '   ');
    add('{"type":"object"}', '{"a":1}', validUtf8: false);
    add('{"type":"object"}', '{"a":1} extra');
    add('{"type":"object"}', '{"a":1}', bodyBytes: 2 * 1024 * 1024);
    add('{"type":"object"}', '', bodyBytes: 2 * 1024 * 1024);
    add('{"type":"string"}', '"\u00e9\u{1F600}"');
    add('{"type":"string"}', '"\\ud800"');
    add('{"properties":{"a":{"type":"string"}}}', '{"a":1,"a":"x"}');
    add('{"properties":{"a":{"type":"string"}}}', '{"a":"x","a":1}');
    add('{"required":["k"]}', '{"k\\u0000":1}');
    // Depth limits.
    String nest(int n, [String leaf = '1']) => '${'[' * n}$leaf${']' * n}';
    String nestSchema(int n) {
      var s = '{"type":"integer"}';
      for (var i = 0; i < n; i++) {
        s = '{"items":$s}';
      }
      return s;
    }
    add(nestSchema(20), nest(20));
    add(nestSchema(60), nest(60));
    add(nestSchema(63), nest(63));
    add(nestSchema(64), nest(64));
    add(nestSchema(65), nest(65));
    add('{"type":"array","items":true}', nest(63));
    add('{"type":"array","items":true}', nest(64));
    add('{"type":"array","items":true}', nest(65));
    add('{"type":"array","items":{"type":"array","items":{"type":"array","items":{"type":"array"}}}}', nest(4));
    // Brackets inside strings do not count towards depth.
    add('{"type":"string"}', '"${'[' * 100}"');
    add('{"type":"string"}', '"\\"${'[' * 100}"');
    // Steps.
    add('{"items":{"type":"integer"}}', '[${List.filled(5000, '1').join(',')}]');
    add('{"items":{"type":"integer"}}', '[${List.filled(100000, '1').join(',')}]');
    add('{"items":{"type":"integer"}}', '[${List.filled(100001, '1').join(',')}]');
    add('{"items":{"type":"integer"}}', '[${List.filled(100002, '"x"').join(',')}]');
    add('{"items":{"type":"integer"}}', '[${List.filled(60, '"x"').join(',')}]');
    add('{"items":{"type":"integer"}}', '[${List.filled(50, '"x"').join(',')}]');
    add('{"items":{"type":"integer"}}', '[${List.filled(51, '"x"').join(',')}]');
    add('{"items":{"type":"integer"}}', '[1,${List.filled(80, '"x"').join(',')}]');
    // Issue caps by path size.
    final longKey = 'k' * 20000;
    add('{"additionalProperties":{"type":"integer"}}', '{"${longKey}1":"a","${longKey}2":"b","${longKey}3":"c","${longKey}4":"d"}');
    // Size limits on the schema.
    add('{"type":"object","description":"${'x' * 70000}"}', '{}');
    final okSchema = '{"type":"object"${' ' * (64 * 1024 - 18)}}';
    add(okSchema, '{}');
    add('{"type":"object"${' ' * (64 * 1024 - 17)}}', '{}');
    add('{"type":"object","e":"\u00e9${'x' * 32760}"}', '{}');
    add('{"a":${'[' * 70}${']' * 70}}', '{}');
    // Many properties.
    final props = [for (var i = 0; i < 300; i++) '"p$i":{"type":"string"}'].join(',');
    final bodyProps = [for (var i = 0; i < 300; i++) '"p$i":$i'].join(',');
    add('{"properties":{$props}}', '{$bodyProps}');
    final req = [for (var i = 0; i < 70; i++) '"r$i"'].join(',');
    add('{"required":[$req]}', '{}');

    // Where an issue is shown in the body.
    const doc = '{ "a": [1, {"b": "x", "c\\u0041": true}], "d": {"e": null}, "a\\"q": 2 }';
    final locations = <Map<String, Object?>>[];
    void loc(String source, List<Object> target) {
      locations.add({'source': source, 'target': target, 'offset': responseJsonLocation(source, target)});
    }
    for (final t in <List<Object>>[
      [], ['a'], ['a', 0], ['a', 1], ['a', 1, 'b'], ['a', 1, 'cA'], ['d'], ['d', 'e'], ['d', 'x'], ['a', 5], ['a"q'], ['zz'], [0], ['a', 'b'],
      ['a', 1, 'b', 'c'],
    ]) {
      loc(doc, t);
    }
    loc('[1,2,3]', [2]);
    loc('[1,2,3]', [3]);
    loc('  [ ]', []);
    loc('  [ ]', [0]);
    loc('{"a":', ['a']);
    loc('{"a":1', ['a']);
    loc('{"a":1,}', ['a']);
    loc('{"a":1,}', []);
    loc('{a:1}', ['a']);
    loc('', []);
    loc('"x"', []);
    loc('12', []);
    loc('true false', []);
    loc('[1 2]', [0]);
    loc('{"é😀":1, "b": [ ]}', ['é😀']);
    loc('{"é😀":1, "b": [ ]}', ['b']);
    loc('{"é😀":1, "b": [ ]}', ['b', 0]);
    loc('{"a":1,"a":2}', ['a']);
    loc(nest(64), [for (var i = 0; i < 64; i++) 0]);
    loc(nest(65), [for (var i = 0; i < 65; i++) 0]);
    loc('{"a":"unterminated', ['a']);
    loc('{"a":"x\\"y","b":1}', ['b']);
    loc('{"a\\u00e9":1}', ['aé']);
    loc('{"a\\x":1}', ['a']);

    File('migration/fixtures/schema_tests.json').writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({'validate': cases, 'location': locations}),
    );
    expect(cases.length, greaterThan(150));
  });
}
