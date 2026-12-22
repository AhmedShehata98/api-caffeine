// Exports the MCP monitor buffers, titles, filters and exports (slice 8g).
// Run: flutter test test/migration/slice8g_mcp_monitor_fixtures_test.dart
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/mcp_lab/mcp_lab.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_monitor_presentation.dart';
import 'package:flutter_test/flutter_test.dart';

class _Session implements McpSession {
  @override
  Stream<RpcFrame> get frames => const Stream.empty();
  @override
  Stream<NetworkEntry> get network => const Stream.empty();
  @override
  Stream<ConsoleLine> get console => const Stream.empty();
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

String pretty(Object? value) => const JsonEncoder.withIndent('  ').convert(value);

DateTime at(Object? millis) =>
    DateTime.utc(2026).add(Duration(milliseconds: (millis as int?) ?? 0));

RpcFrame frameOf(Map<String, Object?> op) {
  final text = op['text']! as String;
  return RpcFrame(
    direction: RpcDirection.values.byName(op['direction']! as String),
    timestamp: at(op['millis']),
    kind: RpcFrameKind.values.byName(op['kind']! as String),
    id: op['id'],
    method: op['method'] as String?,
    rawJson: text,
    size: utf8.encode(text).length,
    redacted: (op['redacted'] as bool?) ?? false,
  );
}

NetworkEntry networkOf(Map<String, Object?> op) => NetworkEntry(
  method: (op['method'] as String?) ?? 'POST',
  url: (op['url'] as String?) ?? 'https://example.test',
  status: op['status'] as int?,
  requestHeaders: {
    for (final e in ((op['requestHeaders'] as Map?) ?? {}).entries)
      e.key as String: List<String>.from(e.value as List),
  },
  responseHeaders: {
    for (final e in ((op['responseHeaders'] as Map?) ?? {}).entries)
      e.key as String: List<String>.from(e.value as List),
  },
  requestBody: op['requestBody'] as String?,
  requestTruncated: (op['requestTruncated'] as bool?) ?? false,
  body: op['body'] as String?,
  truncated: (op['truncated'] as bool?) ?? false,
  duration: Duration(milliseconds: (op['durationMs'] as int?) ?? 0),
);

ConsoleLine consoleOf(Map<String, Object?> op) =>
    ConsoleLine(timestamp: at(op['millis']), text: op['text']! as String);

void apply(McpDiagnosticBuffer buffer, List<Map<String, Object?>> ops) {
  for (final op in ops) {
    switch (op['op']) {
      case 'frame':
        buffer.addFrame(frameOf(op));
      case 'network':
        buffer.addNetwork(networkOf(op));
      case 'console':
        buffer.addConsole(consoleOf(op));
      case 'clear':
        buffer.clear();
    }
  }
}

Map<String, Object?>? body(McpMonitorBody? value) => value == null
    ? null
    : {
        'text': value.text,
        'size': value.size,
        'truncated': value.truncated,
        'fullAvailable': value.fullAvailable,
      };

Map<String, Object?> entryJson(McpMonitorEntry entry) => {
  'sequence': entry.sequence,
  'text': entry.text,
  'size': entry.size,
  'truncated': entry.truncated,
  'fullAvailable': entry.fullAvailable,
  'pairedSequence': entry.pairedSequence,
  'durationMs': entry.duration?.inMilliseconds,
  'requestBody': body(entry.requestBody),
  'frame': entry.frame == null
      ? null
      : {
          'direction': entry.frame!.direction.name,
          'timestamp': entry.frame!.timestamp.toIso8601String(),
          'kind': entry.frame!.kind.name,
          'id': entry.frame!.id,
          'method': entry.frame!.method,
          'rawJson': entry.frame!.rawJson,
          'size': entry.frame!.size,
          'redacted': entry.frame!.redacted,
        },
  'network': entry.network == null
      ? null
      : {
          'method': entry.network!.method,
          'url': entry.network!.url,
          'status': entry.network!.status,
          'body': entry.network!.body,
          'truncated': entry.network!.truncated,
          'requestBody': entry.network!.requestBody,
          'requestTruncated': entry.network!.requestTruncated,
          'durationMs': entry.network!.duration.inMilliseconds,
        },
  'console': entry.console == null
      ? null
      : {
          'timestamp': entry.console!.timestamp.toIso8601String(),
          'text': entry.console!.text,
        },
  'title': mcpMonitorTitle(entry),
};

Map<String, Object?> result(Result<String> value) => switch (value) {
  Success(:final value) => {'ok': value},
  Err(:final failure) => {'error': (failure as dynamic).message},
};

/// The same steps as `McpMonitorActions.loadFull`.
Future<Map<String, Object?>> loadFull(
  McpDiagnosticBuffer buffer,
  McpMonitorKind kind,
  McpMonitorEntry entry,
  McpNetworkBodySide side,
) async {
  if (kind == McpMonitorKind.console ||
      entry.frame?.kind == RpcFrameKind.warning) {
    return result(buffer.copyText(entry.sequence));
  }
  final parsed = await buffer.loadFullJson(entry.sequence, side: side);
  if (!parsed.isSuccess) return result(Result.failure(parsed.failureOrNull!));
  return {'ok': pretty(parsed.valueOrNull)};
}

Future<Map<String, Object?>> bufferCase(
  String name,
  McpMonitorKind kind,
  List<Map<String, Object?>> ops, {
  int capacity = 10000,
  int previewBytes = 256 * 1024,
  int bodyBudgetBytes = 64 * 1024 * 1024,
}) async {
  final buffer = McpDiagnosticBuffer(
    capacity: capacity,
    previewBytes: previewBytes,
    bodyBudgetBytes: bodyBudgetBytes,
  );
  apply(buffer, ops);
  final entries = buffer.entries;
  final copies = <Map<String, Object?>>[];
  final loads = <Map<String, Object?>>[];
  for (var sequence = 0; sequence < 12; sequence++) {
    for (final side in McpNetworkBodySide.values) {
      copies.add({
        'sequence': sequence,
        'side': side.name,
        ...result(buffer.copyText(sequence, side: side)),
      });
    }
  }
  for (final entry in entries) {
    for (final side in McpNetworkBodySide.values) {
      loads.add({
        'sequence': entry.sequence,
        'side': side.name,
        ...await loadFull(buffer, kind, entry, side),
      });
    }
  }
  return {
    'name': name,
    'kind': kind.name,
    'capacity': capacity,
    'previewBytes': previewBytes,
    'bodyBudgetBytes': bodyBudgetBytes,
    'ops': ops,
    'entries': [for (final e in entries) entryJson(e)],
    'dropped': buffer.dropped,
    'retained': buffer.retainedBodyBytes,
    'copies': copies,
    'loads': loads,
  };
}

Map<String, Object?> frameOp(
  Object? id, {
  String direction = 'outgoing',
  String kind = 'request',
  String text = '{}',
  int millis = 0,
  String? method,
  bool redacted = false,
}) => {
  'op': 'frame',
  'direction': direction,
  'kind': kind,
  'id': id,
  'method': method,
  'text': text,
  'millis': millis,
  'redacted': redacted,
};

void main() {
  test('export 8g fixtures', () async {
    const sse = {
      'content-type': ['text/event-stream; charset=utf-8'],
    };
    final cases = <Map<String, Object?>>[
      await bufferCase('network previews', McpMonitorKind.network, [
        {
          'op': 'network',
          'requestBody': '{"request":"é😀"}',
          'body': '{"response":true}',
          'responseHeaders': sse,
        },
        {
          'op': 'network',
          'requestBody': '{}',
          'requestTruncated': true,
          'body': '{}',
        },
      ], previewBytes: 5),
      await bufferCase('network budget', McpMonitorKind.network, [
        {'op': 'network', 'requestBody': '{}', 'body': '{}'},
        {'op': 'network', 'requestBody': '{}', 'body': '{}'},
        {'op': 'network', 'requestBody': '{}', 'body': '{}'},
        {'op': 'network', 'requestBody': '1234567', 'body': '{}'},
      ], bodyBudgetBytes: 8),
      await bufferCase('pairing', McpMonitorKind.protocol, [
        frameOp(1, method: 'ping'),
        frameOp('1', direction: 'incoming', method: 'ping'),
        frameOp(
          1,
          kind: 'response',
          direction: 'incoming',
          millis: 12,
          text: '{"id":1,"result":{}}',
        ),
        frameOp('1', kind: 'response'),
        frameOp(null, kind: 'notification', method: 'notifications/x'),
        frameOp(
          7,
          kind: 'response',
          direction: 'outgoing',
          text: '{"id":7,"result":{"a":1.0,"b":[1,2,{"c":null}]}}',
        ),
        frameOp(
          2,
          kind: 'warning',
          direction: 'incoming',
          text: 'not json at all',
        ),
      ]),
      await bufferCase('ring capacity', McpMonitorKind.protocol, [
        frameOp(1),
        frameOp(1, kind: 'response', direction: 'incoming', millis: 5),
        frameOp(2),
        frameOp(3),
        frameOp(4),
        frameOp(5),
      ], capacity: 3),
      await bufferCase('frame budget', McpMonitorKind.protocol, [
        frameOp(1, text: '1234'),
        frameOp(1, kind: 'response', direction: 'incoming', text: '1234'),
        frameOp(3, text: '1234'),
        frameOp(4, text: 'too-large-for-the-budget'),
      ], capacity: 2, bodyBudgetBytes: 8),
      await bufferCase('utf8 preview', McpMonitorKind.protocol, [
        frameOp(
          1,
          text: '{"text":"é😀[REDACTED]"}',
          redacted: true,
          method: 'tools/call',
        ),
      ], previewBytes: 12),
      await bufferCase('console', McpMonitorKind.console, [
        {'op': 'console', 'text': 'héllo wörld', 'millis': 3},
        {'op': 'console', 'text': 'ok'},
        {'op': 'console', 'text': '😀😀😀'},
      ], previewBytes: 6),
      await bufferCase('event stream', McpMonitorKind.network, [
        {
          'op': 'network',
          'status': 200,
          'requestBody': '{"jsonrpc":"2.0","id":1}',
          'body': '{\n  "a": "}{",\n  "b": [1, 2]\n}\n{"c":"\\"}"}\n',
          'responseHeaders': sse,
          'durationMs': 40,
        },
        {
          'op': 'network',
          'status': 200,
          'body': '{"x":1.0}',
          'responseHeaders': {
            'Content-Type': ['application/json'],
          },
        },
        {'op': 'network', 'status': 500, 'body': 'nope'},
        {'op': 'network', 'status': 200, 'body': '{"a":', 'responseHeaders': sse},
        {'op': 'network', 'status': 200, 'body': 'x{}', 'responseHeaders': sse},
        {
          'op': 'network',
          'status': 200,
          'body': '{"a":1}',
          'truncated': true,
        },
        {'op': 'network', 'status': null, 'body': null, 'requestBody': null},
      ]),
      await bufferCase('clear', McpMonitorKind.protocol, [
        frameOp(1),
        {'op': 'clear'},
        frameOp(2),
      ]),
    ];

    // Titles and filters over one mixed list.
    final buffer = McpDiagnosticBuffer();
    apply(buffer, [
      frameOp(1, method: 'tools/call'),
      frameOp(
        1,
        kind: 'response',
        direction: 'incoming',
        text: '{"secretResult":"not searchable"}',
      ),
      frameOp(null, kind: 'notification', method: 'notifications/progress'),
      frameOp('abc', direction: 'incoming', method: 'sampling/createMessage'),
      frameOp(2, kind: 'warning', direction: 'incoming', text: 'oops'),
    ]);
    final entries = buffer.entries;
    final filters = <Map<String, Object?>>[];
    for (final query in ['', 'TOOLS/', 'secretResult', 'abc', 'id 1', 'warning']) {
      for (final direction in <String?>[null, 'incoming']) {
        for (final kind in <String?>[null, 'notification', 'warning']) {
          final rows = filterMcpMonitorEntries(
            entries,
            query: query,
            direction: direction == null
                ? null
                : RpcDirection.values.byName(direction),
            kind: kind == null ? null : RpcFrameKind.values.byName(kind),
          );
          filters.add({
            'query': query,
            'direction': direction,
            'kind': kind,
            'sequences': [for (final e in rows) e.sequence],
          });
        }
      }
    }

    // Console and network titles.
    final consoleBuffer = McpDiagnosticBuffer();
    apply(consoleBuffer, [
      {'op': 'console', 'text': 'first line\nsecond line'},
      {'op': 'console', 'text': 'x' * 1500},
      {'op': 'console', 'text': ''},
    ]);
    final networkBuffer = McpDiagnosticBuffer();
    apply(networkBuffer, [
      {'op': 'network', 'method': 'GET', 'url': 'https://a.test/x?y=1', 'body': ''},
    ]);
    final titles = [
      for (final e in [...consoleBuffer.entries, ...networkBuffer.entries])
        mcpMonitorTitle(e),
    ];
    final consoleFilter = [
      for (final q in ['first', 'SECOND', 'xxxx', 'GET a.test'])
        {
          'query': q,
          'sequences': [
            for (final e in filterMcpMonitorEntries(
              [...consoleBuffer.entries, ...networkBuffer.entries],
              query: q,
            ))
              e.sequence,
          ],
        },
    ];

    // Exports through the real actions.
    Future<Map<String, Object?>> exportCase(
      String name,
      McpMonitorKind kind,
      List<Map<String, Object?>> ops, {
      String query = '',
    }) async {
      final monitor = McpSessionDiagnostics(_Session());
      final target = switch (kind) {
        McpMonitorKind.protocol => monitor.protocol,
        McpMonitorKind.network => monitor.network,
        McpMonitorKind.console => monitor.console,
      };
      apply(target, ops);
      final actions = McpMonitorActions(monitor, () => true);
      final rows = filterMcpMonitorEntries(target.entries, query: query);
      final out = await actions.export(kind, rows);
      await monitor.dispose();
      return {
        'name': name,
        'kind': kind.name,
        'ops': ops,
        'query': query,
        'export': result(out),
      };
    }

    final exports = <Map<String, Object?>>[
      await exportCase('protocol', McpMonitorKind.protocol, [
        frameOp(1, method: 'tools/call', text: '{"id":1,"a":1.0}'),
        frameOp(
          1,
          kind: 'response',
          direction: 'incoming',
          millis: 12,
          text: '{"id":1,"result":{}}',
          redacted: true,
        ),
        frameOp(null, kind: 'notification', method: 'n', millis: 40),
      ]),
      await exportCase(
        'protocol filtered',
        McpMonitorKind.protocol,
        [
          frameOp(1, method: 'tools/call'),
          frameOp(2, method: 'ping'),
        ],
        query: 'ping',
      ),
      await exportCase('network', McpMonitorKind.network, [
        {
          'op': 'network',
          'method': 'POST',
          'url': 'https://example.test/mcp',
          'status': 200,
          'requestHeaders': {
            'content-type': ['application/json'],
            'x-many': ['a', 'b'],
          },
          'responseHeaders': sse,
          'requestBody': '{"q":1}',
          'body': '{"r":2}',
          'durationMs': 7,
        },
        {'op': 'network', 'body': null},
      ]),
      await exportCase('console', McpMonitorKind.console, [
        {'op': 'console', 'text': 'héllo\n"quoted"', 'millis': 1},
      ]),
      await exportCase('empty', McpMonitorKind.console, []),
      await exportCase('too large', McpMonitorKind.console, [
        for (var i = 0; i < 5; i++) {'op': 'console', 'text': 'a' * 70000},
      ]),
      await exportCase('long text cut', McpMonitorKind.console, [
        {'op': 'console', 'text': '${'b' * 65535}😀tail'},
      ]),
    ];

    final headerDisplay = [
      for (final value in [
        'plain',
        '=?base64?SGVsbG8=?=',
        '=?base64?!!!?=',
        '=?base64?',
        '=?base64?w6k=?=',
      ])
        {'input': value, 'output': mcpDiagnosticHeaderDisplay(value)},
    ];

    File('migration/fixtures/mcp_8g.json').writeAsStringSync(
      pretty({
        'buffers': cases,
        'titles': titles,
        'consoleFilters': consoleFilter,
        'filterEntries': [for (final e in entries) entryJson(e)],
        'filters': filters,
        'exports': exports,
        'headerDisplay': headerDisplay,
      }),
    );
  });
}
