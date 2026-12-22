// Exports MCP SSE parsing, proxy choice and HTTP status mapping (slice 8c).
// Run: flutter test test/migration/slice8c_mcp_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/mcp_lab/models/mcp_failure.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_diagnostic_sanitizer.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_error_mapper.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_http_diagnostic_body.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_proxy.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_sse_parser.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('export MCP HTTP fixtures', () async {
    final sse = <Map<String, Object?>>[];
    for (final (wire, limit) in <(String, int)>[
      ('data: a\n\ndata:b\ndata:  c\n\n', 100),
      ('\uFEFFid: 1\r\nretry: 42\r\ndata:\r\n\r\ndata\n\nid\n\n', 100),
      ('event: endpoint\ndata: /m\n\ndata: {}\n\nevent:\ndata: {}\n\n', 100),
      ('id: ok\nid: bad\u0000id\nretry: 3\nretry: -1\nretry: 1.5\nretry\nretry:\ndata: {}\n\n', 200),
      ('retry: ${'9' * 40}\n\n', 100),
      (': comment\nunknown: x\ndatax: y\n\nevent: lonely\n\ndata: after\n\n', 100),
      ('data: 雪\rdata: 2\r\r', 100),
      ('id: safe\ndata:\n\nid: partial\ndata: unfinished', 100),
      ('data: 1\n\ndata: ${'x' * 40}\n\n', 20),
      ('data: 1\n\n: trailing comment', 100),
    ]) {
      for (final step in [1, 4096]) {
        final bytes = utf8.encode(wire);
        final chunks = [
          for (var i = 0; i < bytes.length; i += step)
            bytes.sublist(i, i + step > bytes.length ? bytes.length : i + step),
        ];
        final events = <Map<String, Object?>>[];
        var end = 'ok';
        try {
          await for (final event in mcpSseEvents(Stream.fromIterable(chunks), maxBytes: limit)) {
            events.add({'data': event.data, 'id': event.id, 'retry': event.retryMilliseconds, 'type': event.type});
          }
        } on McpSseIncompleteEvent {
          end = 'incomplete';
        } on FormatException {
          end = 'malformed';
        }
        sse.add({'wire': wire, 'limit': limit, 'step': step, 'events': events, 'end': end});
      }
    }

    final proxies = <Map<String, Object?>>[];
    void proxy(String target, String? settings, Map<String, String> environment) {
      final result = resolveMcpProxy(Uri.parse(target), settings, environment);
      proxies.add({
        'target': target,
        'settings': settings,
        'environment': environment,
        'result': switch (result) {
          Success(:final value) => value == null ? null : '${value.scheme}://${value.userInfo}@${value.host}:${value.port}',
          Err(:final failure) => failure.message,
        },
      });
    }

    const env = {'HTTP_PROXY': 'http://env:1', 'https_proxy': 'http://u:p%40@secure:2', 'HTTPS_PROXY': 'http://upper:3'};
    for (final target in ['http://example.com/x', 'https://example.com/x']) {
      proxy(target, null, env);
      proxy(target, '  ', env);
      proxy(target, ' http://settings:8 ', env);
      proxy(target, null, {});
    }
    for (final target in ['http://localhost:9', 'http://LOCALHOST./', 'http://127.5.0.1/', 'http://[::1]:3/', 'http://localhost.example/']) {
      proxy(target, 'http://settings:8', env);
    }
    for (final bad in ['localhost:8080', 'socks5://p:1', 'http://', 'nonsense']) {
      proxy('http://example.com', bad, {});
    }
    for (final entry in [
      '*', 'example.com', '.example.com', '*.example.com', 'EXAMPLE.com.', 'api.example.com', 'ample.com',
      'example.com:80', 'example.com:8443', 'example.com:443', 'other.org, example.com', 'example.com:x', '',
      '10.1.2.3', '10.0.0.0/8', '10.1.2.0/24', '10.1.2.3/32', '10.1.2.0/33', '0.0.0.0/0', '10.0.0.0/8/1',
      'fd00::/8', 'fd00::1', '[fd00::1]:8443', '[fd00::1]',
    ]) {
      for (final target in [
        'http://api.example.com/', 'https://example.com/', 'https://example.com:8443/', 'http://10.1.2.3/', 'https://[fd00::1]:8443/',
      ]) {
        proxy(target, 'http://settings:8', {'NO_PROXY': entry});
      }
    }

    final now = DateTime.utc(2026, 12, 21, 12);
    final mapper = McpErrorMapper(McpDiagnosticSanitizer());
    final statuses = <Map<String, Object?>>[];
    for (final (status, retry) in <(int, String?)>[
      (401, null), (403, null), (404, null), (500, null), (302, null), (429, null), (429, '2'), (429, ' 30 '),
      (429, '-1'), (429, 'soon'), (429, 'Mon, 21 Dec 2026 12:00:10 GMT'), (429, 'Mon, 21 Dec 2026 11:00:00 GMT'),
      (429, 'Monday, 21-Dec-26 12:01:00 GMT'), (429, 'Mon Dec 21 12:00:05 2026'),
    ]) {
      final failure = mapper.http(status, retryAfter: retry, now: now);
      statuses.add({
        'status': status,
        'retryAfter': retry,
        'result': {
          'message': failure.message,
          'code': failure is McpCoded ? (failure as McpCoded).code.wireValue : null,
          'retryMs': failure is McpCoded ? (failure as McpCoded).retryAfter?.inMilliseconds : null,
        },
      });
    }

    final bodies = <Map<String, Object?>>[];
    for (final (limit, parts) in <(int, List<String>)>[
      (100, ['a', 'b']), (4, ['abc']), (4, ['abc', '']), (4, ['abcd']), (4, ['ab', 'cd']), (5, ['雪雪']), (8, ['雪', '雪']),
    ]) {
      final body = McpHttpDiagnosticBody(limitBytes: limit);
      parts.forEach(body.add);
      bodies.add({'limit': limit, 'parts': parts, 'text': body.text, 'truncated': body.truncated});
    }

    File('migration/fixtures/mcp_8c.json').writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({
        'now': now.millisecondsSinceEpoch,
        'sse': sse,
        'proxies': proxies,
        'statuses': statuses,
        'bodies': bodies,
      }),
    );
  });
}
