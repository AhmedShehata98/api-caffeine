// Exports MCP server rules from the Dart app for the Rust port (slice 8a).
// Run: flutter test test/migration/slice8a_mcp_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/mcp_lab/models/mcp_launch_trust.dart';
import 'package:api_caffeine/modules/mcp_lab/models/mcp_server.dart';
import 'package:api_caffeine/modules/mcp_lab/repositories/mcp_trust_digest.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_approval_summary.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_server_validator.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('export MCP server fixtures', () {
    final drafts = <Map<String, Object?>>[];
    void draft(Map<String, Object?> input, [List<String> confirmed = const []]) {
      final full = <String, Object?>{
        'name': 'Server',
        'transport': 'http',
        'command': null,
        'url': null,
        'args': <String>[],
        'cwd': null,
        'env': <String, String>{},
        'headers': <String, String>{},
        'secretKeys': <String>[],
        'settings': {'protocolEra': 'legacy', 'timeoutSeconds': null},
        ...input,
      };
      final result = validateMcpServerDraft(
        McpServerDraft.fromJson(jsonDecode(jsonEncode(full)) as Map<String, dynamic>),
        confirmedPlaintextHeaders: confirmed.toSet(),
      );
      drafts.add({
        'input': full,
        'confirmed': confirmed,
        if (result.valueOrNull case final value?)
          'ok': jsonDecode(jsonEncode(value.toJson()))
        else
          'error': result.failureOrNull!.message,
      });
    }

    const http = 'https://api.test/mcp';
    draft({'url': http});
    for (final name in ['', '   ', '\u00a0x\ufeff', 'n' * 255, 'n' * 256, '\u{1f600}' * 128]) {
      draft({'name': name, 'url': http});
    }
    draft({});
    draft({'command': 'node', 'url': http});
    draft({'command': '  ', 'url': '  '});
    draft({'command': '  node  ', 'cwd': '  ', 'transport': 'http', 'args': ['a', '']});
    draft({'command': 'node', 'transport': 'sse', 'cwd': ' /tmp '});
    draft({'url': http, 'transport': 'sse'});
    draft({'url': http, 'transport': 'stdio'});
    for (final url in [
      ' $http ',
      'HTTP://Host/x',
      'ftp://host',
      'host/path',
      '//host',
      'http:',
      'http://',
      'http:///path',
      'http://user:pw@host',
      'http://@host',
      'http:\\\\user@host',
      'http://host/a@b',
      'http://host?x=@',
      'http://host#@',
      'http://[::1]:80/x',
      'http://[::1',
      'http://host:abc',
      'http://a b/',
      'https://exa%mple',
      'http:host',
      'not a url',
    ]) {
      draft({'url': url});
    }
    for (final seconds in [0, -1, 1]) {
      draft({'url': http, 'settings': {'protocolEra': 'modern', 'timeoutSeconds': seconds}});
    }
    for (final headers in [
      {' X-Ok ': 'v'},
      {'': 'v'},
      {'bad name': 'v'},
      {'a:b': 'v'},
      {'A': '1', 'a ': '2'},
      {'a': 'line\nbreak'},
      {'a': 'cr\r'},
      {'Authorization': 'Bearer x', 'X-Api-Key': 'k', 'my-token': 't', 'my-secret': 's', 'cookie': 'c', 'token': 'plain', 'Proxy-Authorization': 'p'},
      {'\u212a-key': 'v'},
    ]) {
      draft({'url': http, 'headers': headers});
    }
    draft({'url': http, 'headers': {'Authorization': 'x', 'X-Key': 'y'}}, [' AUTHORIZATION ']);
    draft({'url': http, 'headers': {'Authorization': 'x'}, 'secretKeys': ['header. Authorization ']}, ['authorization']);
    for (final env in [
      {'A': '1'},
      {'': '1'},
      {'A B': '1'},
      {'A=B': '1'},
      {'A\u0000': '1'},
      {'A\ufeff': '1'},
    ]) {
      draft({'command': 'node', 'env': env});
    }
    draft({'command': 'node', 'env': {'T': 'v', 'A': 'w'}, 'secretKeys': ['env.T', 'env.A', 'env.T']});
    draft({'command': 'node', 'secretKeys': ['env.T']});
    draft({'url': http, 'secretKeys': ['header.x']});
    draft({'url': http, 'secretKeys': ['other']});

    final key = List<int>.generate(32, (i) => i * 7 % 256);
    const context = McpAccessContext(userId: 'u-1', projectId: 'p-1', generation: 3);
    final trust = <Map<String, Object?>>[];
    final snapshots = [
      McpLaunchSnapshot(command: 'node', executable: r'C:\bin\node.exe', cwd: r'C:\w', args: ['s.js'], environment: {'A': '1', 'B': ''}),
      McpLaunchSnapshot(
        command: 'x "q" \\ / \b\f\n\r\t\u0000\u001f\u007f\u2028\u2029',
        executable: 'é中\u{1f600}',
        cwd: '',
        args: [],
        environment: {'z': '\u0001', '\uffff': 'b', '\u{10000}': 'a', 'Z': 'c'},
      ),
      McpLaunchSnapshot(command: 'node', executable: r'C:\bin\node.exe', cwd: r'C:\w', args: ['s.js', '-v'], environment: {'B': '', 'C': '3'}),
    ];
    final records = [
      for (final s in snapshots)
        digestMcpLaunch(deviceKey: key, context: context, serverId: 's-1', snapshot: s),
    ];
    for (var i = 0; i < snapshots.length; i++) {
      final s = snapshots[i];
      trust.add({
        'snapshot': {'command': s.command, 'executable': s.executable, 'cwd': s.cwd, 'args': s.args, 'environment': s.environment},
        'record': records[i].toJson(),
        'againstFirst': compareMcpTrust(records[0], records[i]).changedFields,
      });
    }

    final masks = <Map<String, Object?>>[];
    final server = McpServer(
      id: 's',
      projectId: 'p',
      draft: const McpServerDraft(
        name: 'n',
        transport: McpTransport.stdio,
        env: {'T': 'a b/"c"', 'S': 'a b', 'E': '', 'P': 'plain'},
        headers: {'x-key': 'é&=+'},
        secretKeys: ['env.T', 'env.S', 'env.E', 'env.gone', 'header.x-key'],
      ),
    );
    for (final text in [
      'a b/"c" a b plain',
      r'a%20b%2F%22c%22 a b/\"c\" %C3%A9%26%3D%2B é&=+',
      'http://h/?token=abc&x=1&Password=p%20q#f ?code= end&api_key=1 2',
      'token=not-a-query ?tokens=1 &secret=s&key=k',
    ]) {
      masks.add({'text': text, 'result': maskMcpServerText(server, text)});
    }

    File('migration/fixtures/mcp_8a.json').writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({
        'drafts': drafts,
        'trust': {'key': key, 'userId': 'u-1', 'projectId': 'p-1', 'serverId': 's-1', 'cases': trust},
        'masks': {'server': jsonDecode(jsonEncode(server.draft.toJson())), 'cases': masks},
      }),
    );
  });
}
