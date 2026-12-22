// Exports MCP redaction and error mapping from the Dart app (slice 8b).
// Run: flutter test test/migration/slice8b_mcp_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/mcp_lab/models/mcp_failure.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_diagnostic_sanitizer.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_error_mapper.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('export MCP redaction fixtures', () {
    const secrets = ['s3cr3t value+/=', 'two\nlines-here', 'é"q\\', 'ab'];
    final texts = [
      'plain',
      'has s3cr3t value+/= inside',
      's3cr3t%20value%2B%2F%3D and s3cr3t%20value%2b%2f%3d and s3cr3t+value%2B%2F%3D',
      '=?base64?${base64Encode(utf8.encode(secrets[0]))}?=',
      r'é\"q\\ é"q\ %C3%A9%22q%5C lines-here two',
      'http://h/p?token=abc&x=1&Access_Token=d%20e#f?key=&co%64e=9 ?%C3=1 ?a+b=2',
      'Authorization: Bearer xyz\nnext line\r\nX-Api-Key:k',
      'x-auth-token : t1\nmy-secret:t2\nset-cookie: a=1\nProxy-Authorization:\tp',
      'xauthorization: no\ncookies: no\nthe cookie: yes',
      '{"authorization":"Bearer \\"q\\" tail","a":1,"x-api-key": 42,\n"b":2}',
      '{"Cookie":"unterminated',
      '{"auth-token" : "v", "tokens":"keep"}',
      '[REDACTED] ab [REDACTED]',
    ];
    final textCases = [
      for (final text in texts) {'text': text, 'result': McpDiagnosticSanitizer(secretValues: secrets).text(text)},
    ];

    final frames = <Map<String, Object?>>[];
    final wires = [
      '{"jsonrpc":"2.0","id":1,"result":{"ok":true}}',
      '{ "spaced" : "keep" }',
      '{"a":"s3cr3t value+/=","n":1.5,"s3cr3t value+/=":[null,false]}',
      '{"headers":{"Authorization":"Bearer zzz-token","cookie":["sid=abc123; Path=/"]},"echo":"zzz-token abc123"}',
      '{"set-cookie":"id=q7q7q7; theme=light","later":"q7q7q7 light"}',
      '{"url":"http://h?password=pw"}',
      'not json s3cr3t value+/=',
      '"just a string with ?secret=1"',
    ];
    for (final wire in wires) {
      final got = McpDiagnosticSanitizer(secretValues: secrets).frame(wire);
      frames.add({'wire': wire, 'result': got.text, 'redacted': got.redacted});
    }

    final sentinel = base64Encode(utf8.encode('{"cookie":"k=deep-value-1","x":"deep-value-1"}'));
    final headerCases = <Map<String, Object?>>[];
    for (final headers in <Map<String, List<String>>>[
      {
        'Echo': ['token-123 basic-456 c1 c2 s1 Path'],
        'Authorization': ['Bearer token-123'],
        'proxy-authorization': ['  basic   basic-456  '],
        'Cookie': ['a=c1; b = c2 ;flag'],
        'Set-Cookie': ['s=s1; Path=/x'],
      },
      {
        'mcp-name': ['=?base64?$sentinel?=', '=?base64?!!?=', 'deep-value-1'],
        'x-note': ['s3cr3t value+/=', 'url?code=5'],
      },
      {
        'my-key': ['=?base64?${base64Encode(utf8.encode('hidden-9'))}?='],
        'seen': ['hidden-9'],
      },
    ]) {
      headerCases.add({
        'headers': headers,
        'result': McpDiagnosticSanitizer(secretValues: secrets).headers(headers),
      });
    }

    final errors = <Map<String, Object?>>[];
    final mapper = McpErrorMapper(McpDiagnosticSanitizer(secretValues: secrets));
    for (final (code, message, method, data) in <(int, String, String, Map<String, dynamic>?)>[
      (-32602, 'Unknown tool: x', 'tools/call', null),
      (-32602, 'Tool foo NOT FOUND', 'tools/call', null),
      (-32002, 'No such tool', 'tools/call', null),
      (-32602, 'bad', 'tools/call', null),
      (-32602, 'unknown tool', 'resources/read', null),
      (-32002, 'x', 'resources/read', null),
      (-32020, 'x', 'm', null),
      (-32021, 'x', 'm', null),
      (-32022, 'x', 'm', {'supported': ['2025-11-25', 4, 'ab']}),
      (-32022, 'x', 'm', {'supported': 'no'}),
      (-32603, 'x', 'm', null),
    ]) {
      final failure = mapper.rpc(code, message, data: data, method: method);
      errors.add({
        'code': code,
        'message': message,
        'method': method,
        'data': data,
        'result': {
          'message': failure.message,
          'code': failure is McpCoded ? (failure as McpCoded).code.wireValue : null,
          'supported': failure is McpCoded ? (failure as McpCoded).supportedVersions : null,
        },
      });
    }

    File('migration/fixtures/mcp_8b.json').writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({
        'secrets': secrets,
        'texts': textCases,
        'frames': frames,
        'headers': headerCases,
        'errors': errors,
      }),
    );
  });
}
