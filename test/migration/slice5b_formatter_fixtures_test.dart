// Writes migration/fixtures/formatting.json from the running Dart code. Run:
//   flutter test test/migration/slice5b_formatter_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/requests/models/http_response_result.dart';
import 'package:api_caffeine/modules/requests/services/json_formatter.dart';
import 'package:api_caffeine/modules/requests/services/response_body_formatter.dart';
import 'package:flutter_test/flutter_test.dart';

HttpResponseResult response(String body, [Map<String, List<String>> headers = const {}]) => HttpResponseResult(
  statusCode: 200,
  headers: headers,
  body: body,
  duration: Duration.zero,
  sizeBytes: body.length,
);

Future<String?> _try(Future<String?> Function() f) async {
  try {
    return await f();
  } on Object {
    return null;
  }
}

Future<String?> _threw(Future<String?> Function() f) async {
  try {
    await f();
    return null;
  } on Object catch (e) {
    return e.runtimeType.toString();
  }
}

void main() {
  test('write formatting fixtures', () async {
    final json = <String>[
      '{}', '[]', '{"a":1}', '[1,2,3]', '{"a":{"b":[1,{"c":null}]}}', '  {"a" : 1 }  ', '\n[\n]\n',
      '1', '-0', '-0.0', '0.0', '1.0', '1.5', '1e3', '1E3', '1e+3', '1e-7', '1.5e-7', '1e21', '1e20', '1.0e21', '123456789012345678901234567890',
      '9223372036854775807', '9223372036854775808', '-9223372036854775808', '-9223372036854775809', '12345678901234567890',
      '0.1', '0.30000000000000004', '100000000000000000000', '1e22', '1e-5', '0.000001', '0.0000001', '123456.789e3',
      '1.7976931348623157e308', '1e309', '-1e309', '5e-324', '4.9e-324', '1e-400',
      '"str"', 'true', 'false', 'null', '""',
      '"a\\"b\\\\c\\/d\\b\\f\\n\\r\\t"', '"\\u0000\\u001f\\u007f\\u0080\\u2028\\u2029"', '"é✓😀"', '"\\ud83d\\ude00"', '"\\ud83d"', '"\\ude00"', '"\\u00e9"',
      '"\\u003c\\u003e\\u0026"', '"</script>"', '{"a":1,"a":2}', '{"b":1,"a":2,"b":3}', '{"":1}', '{"é":"✓"}', '{"a":[]}', '{"a":{}}', '[[],{}]', '[[[[]]]]',
      '[1,]', '{"a":1,}', '{a:1}', "{'a':1}", '[01]', '[1.]', '[.5]', '[+1]', '[1e]', '[NaN]', '[Infinity]', '[-Infinity]', '["a\nb"]', '["a\tb"]', '"\\x"',
      '', ' ', '{', '[', '{"a"', 'nul', 'true false', '{"a":1} x', '[1] [2]', '\u00a0[1]', '\ufeff[1]', '[1]\u00a0',
      '[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20]',
      '{"a":"b","c":["d",{"e":"f"}],"g":{"h":{"i":{}}}}',
      '[true,false,null,"x",1,1.5]',
      '{"long":"${'x' * 300}"}',
      '[${List.filled(100, '0').join(',')}]',
    ];
    final prettyJson = [
      for (final s in json)
        {
          'input': s,
          'output': await _try(() => prettyPrintJson(s)),
          'threw': await _threw(() => prettyPrintJson(s)),
          'looksLikeJson': looksLikeJson(s),
        },
    ];
    // Deep nesting: where Dart gives up.
    final deep = <Map<String, Object?>>[];
    for (final depth in [10, 100, 500, 900, 1000, 1500, 3000, 10000]) {
      final s = '${'[' * depth}${']' * depth}';
      final out = await _try(() => prettyPrintJson(s));
      deep.add({'depth': depth, 'ok': out != null, 'length': out?.length});
    }

    const ct = 'content-type';
    final cases = <Map<String, Object?>>[
      {'headers': {ct: ['application/json']}, 'body': '{"a":1}'},
      {'headers': {ct: ['application/json; charset=utf-8']}, 'body': '{"a":1}'},
      {'headers': {ct: ['Application/JSON']}, 'body': '[1]'},
      {'headers': {ct: ['text/json']}, 'body': '[1]'},
      {'headers': {ct: ['application/vnd.api+json']}, 'body': '{"a":1}'},
      {'headers': {'Content-Type': ['application/json']}, 'body': '{"a":1}'},
      {'headers': {ct: ['application/json']}, 'body': 'not json'},
      {'headers': {ct: ['text/plain']}, 'body': '{"a":1}'},
      {'headers': {ct: ['text/plain']}, 'body': '  [1]'},
      {'headers': {ct: ['text/plain']}, 'body': 'plain'},
      {'headers': {ct: ['']}, 'body': '{"a":1}'},
      {'headers': <String, List<String>>{}, 'body': '{"a":1}'},
      {'headers': <String, List<String>>{}, 'body': 'x'},
      {'headers': {ct: ['text/html']}, 'body': '<p>x</p>'},
      {'headers': {ct: ['text/html']}, 'body': ''},
      {'headers': {ct: ['text/csv']}, 'body': '{"a":1}'},
      {'headers': {ct: ['application/octet-stream']}, 'body': '{"a":1}'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>1</b><c/></a>'},
      {'headers': {ct: ['text/xml']}, 'body': '<?xml version="1.0"?><a><b>1</b></a>'},
      {'headers': {ct: ['application/atom+xml']}, 'body': '<a><b>1</b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>text</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>  text  </a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>x</b> tail <c/></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>\n  <b>1</b>\n  <b>2</b>\n</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><![CDATA[x < y]]></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b><![CDATA[x]]></b><c>1</c></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a xml:space="preserve"><b> 1 </b><c>2</c></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a x="1" y=\'2\'><b/></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<!-- c --><a><!-- inner --><b>1</b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE a>\n<a><b>1</b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>1</b></a><c/>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': ''},
      {'headers': {ct: ['application/xml']}, 'body': '<a>&amp; &lt; &#65;</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>é✓</b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<ns:a xmlns:ns="u"><ns:b>1</ns:b></ns:a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>1</b><b>2</b><b/></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>\n</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b> </b></a>'},
      {'headers': {ct: ['application/rss+xml']}, 'body': '<rss version="2.0"><channel><title>T</title></channel></rss>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>x &gt; y &quot; &apos;</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a b="&lt;&amp;&quot;&apos;&gt;&#10;&#x41;"><c/></a>'},
      {'headers': {ct: ['application/xml']}, 'body': "<a b='x\"y'><c/></a>"},
      {'headers': {ct: ['application/xml']}, 'body': '<a   x = "1"   y="2"  />'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b/>\n\n<c/></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>\r\n<b>1</b>\r\n</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b xml:space="preserve">\n <c/>\n</b><d>\n <e/>\n</d></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>t<b>\n <c/>\n</b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<?xml version="1.0"?><?pi data?><a/>'},
      {'headers': {ct: ['application/xml']}, 'body': '<!DOCTYPE a [<!ENTITY e "v">]><a>&e;</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>&unknown;</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>1</b></a>\n\n<!-- end -->\n'},
      {'headers': {ct: ['application/xml']}, 'body': '  <a><b>1</b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>1</b><!-- c --></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><![CDATA[]]></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b><c><d>deep</d></c></b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a x="1" x="2"/>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b></b></a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a>\u00a0</a>'},
      {'headers': {ct: ['application/xml']}, 'body': '<1a/>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a b=1/>'},
      {'headers': {ct: ['application/xml']}, 'body': '<a><b>1</c></a>'},
      {'headers': {ct: ['application/json', 'text/plain']}, 'body': '[1]'},
      {'headers': {'x': ['1']}, 'body': '[1]'},
    ];
    final formatted = <Map<String, Object?>>[];
    for (final c in cases) {
      final headers = {
        for (final e in (c['headers']! as Map<String, List<String>>).entries) e.key: e.value,
      };
      final r = response(c['body']! as String, headers);
      formatted.add({
        'headers': c['headers'],
        'body': c['body'],
        'source': responseSource(r)?.name,
        'pretty': await _try(() => formatResponseBody(r)),
        'threw': await _threw(() => formatResponseBody(r)),
      });
    }

    File('migration/fixtures/formatting.json')
      ..createSync(recursive: true)
      ..writeAsStringSync(const JsonEncoder.withIndent('  ').convert({
        'prettyJson': prettyJson,
        'deep': deep,
        'formatBody': formatted,
      }));
  });
}
