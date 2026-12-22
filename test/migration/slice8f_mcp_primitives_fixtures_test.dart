// Exports MCP URI templates, resource and prompt services, completions and export names (slice 8f).
// Run: flutter test test/migration/slice8f_mcp_primitives_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/mcp_lab/mcp_lab.dart';
import 'package:api_caffeine/modules/mcp_lab/models/mcp_uri_template_input.dart';
import 'package:api_caffeine/modules/mcp_lab/providers/mcp_resources_provider.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_resource_export_service.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_uri_template.dart';
import 'package:flutter_test/flutter_test.dart';

class _Session implements McpSession {
  late Future<Result<Map<String, dynamic>>> Function(String, Map<String, dynamic>) respond;
  @override
  Future<Result<Map<String, dynamic>>> request(String method, Map<String, dynamic> params, {Object? id, Duration? timeout}) =>
      respond(method, params);
  @override
  Future<Result<void>> close() async => const Result.success(null);
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Map<String, Object?> failure(Object failure) => {
  'message': (failure as dynamic).message,
  'code': failure is McpCoded ? failure.code.wireValue : null,
};

Map<String, Object?> outcome<T>(Result<T> result, Object? Function(T) ok) => switch (result) {
  Success(:final value) => {'ok': ok(value)},
  Err(failure: final f) => {'error': failure(f)},
};

String pretty(Object? value) => const JsonEncoder.withIndent('  ').convert(value);

Object? plain(Object? value) => jsonDecode(jsonEncode(value));

McpUriTemplateInputKind kindOf(String name) => McpUriTemplateInputKind.values.byName(name);

void main() {
  test('export 8f fixtures', () async {
    final sources = <String>[
      '',
      'plain',
      'a{x}b',
      '{x}',
      '{+x}',
      '{#x}',
      '{.x}',
      '{/x}',
      '{;x}',
      '{?x}',
      '{&x}',
      '{x,y}',
      '{?x,y}',
      '{/x,y}',
      '{+x,y}',
      '{x*}',
      '{?x*}',
      '{;x*}',
      '{/x*}',
      '{x:3}',
      '{?x:2,y}',
      '{x:0}',
      '{x:10000}',
      '{x:3*}',
      '{}',
      '{',
      '}',
      'a}',
      '{x',
      '{+}',
      '{x y}',
      '{%41}',
      '{a.b}',
      '{a..b}',
      '{a.}',
      '{.a}',
      '{x,}',
      '{,x}',
      'x%41',
      'x%4',
      'x%ZZ',
      'x%',
      'a b',
      'a\u0080',
      'a|b',
      'a"b',
      'a\\b',
      'a^b',
      'a`b',
      'a<b>',
      'é{x}',
      '{é}',
      'file:///{path}/{name}.txt',
      'https://e.com/{+path}{?q,page}',
      'https://e.com/a%20b/{x}',
      '{x}{y}{z}',
      '{#x,y}{.z}',
      '{x}{x}',
      List.generate(128, (i) => '{a}').join(),
      List.generate(129, (i) => '{a}').join(),
      List.generate(64, (i) => '{v$i}').join(),
      List.generate(65, (i) => '{v$i}').join(),
      'a' * 16384,
      'a' * 16385,
      'é' * 8192,
      'é' * 8193,
      '{x:12345}',
      '{x:9999}',
      '{x:-1}',
      '{x:1:2}',
      '{x**}',
      '{*}',
    ];
    final templates = <Map<String, Object?>>[];
    final parsed = <String, McpUriTemplate>{};
    for (final source in sources) {
      final result = McpUriTemplate.parse(source);
      if (result case Success(:final value)) parsed[source] = value;
      templates.add({
        'source': source,
        'result': outcome(result, (t) => t.variables),
      });
    }

    String long(String c, int n) => c * n;
    final inputCases = <Map<String, Object?>>[];
    for (final (kind, text) in <(String, String)>[
      ('text', ''),
      ('text', 'abc'),
      ('text', long('a', 4096)),
      ('text', long('a', 4097)),
      ('text', long('é', 2048)),
      ('text', long('é', 2049)),
      ('list', '["a","b"]'),
      ('list', '[]'),
      ('list', '[1]'),
      ('list', '["a",["b"]]'),
      ('list', '{"a":"b"}'),
      ('list', '"x"'),
      ('list', 'x'),
      ('list', ''),
      ('list', '[${List.generate(128, (i) => '"a"').join(',')}]'),
      ('list', '[${List.generate(129, (i) => '"a"').join(',')}]'),
      ('list', '["${long('a', 4096)}"]'),
      ('list', '["${long('é', 2049)}"]'),
      ('object', '{"k":"v"}'),
      ('object', '{}'),
      ('object', '{"k":1}'),
      ('object', '{"k":{"n":"v"}}'),
      ('object', '["a"]'),
      ('object', 'null'),
      ('object', '{"k":"v","k":"w"}'),
      ('object', '{${List.generate(128, (i) => '"k$i":"v"').join(',')}}'),
      ('object', '{${List.generate(129, (i) => '"k$i":"v"').join(',')}}'),
      ('object', 'nope'),
    ]) {
      final result = McpUriTemplate.parseInput(McpUriTemplateInput(text, kind: kindOf(kind)));
      inputCases.add({
        'kind': kind,
        'text': text,
        'result': switch (result) {
          Success(:final value) => {'ok': value},
          Err(failure: final f) => {'error': (f as dynamic).message},
        },
      });
    }

    final profiles = <String, List<(String, String)>>{
      'text-special': [('text', 'a b/c?d&e=f#g'), ('text', 'é😀%41')],
      'text-empty': [('text', '')],
      'list': [('list', '["a","b c","é"]')],
      'list-empty': [('list', '[]')],
      'object': [('object', '{"k":"v w","e":"","é":"😀"}')],
      'object-empty': [('object', '{}')],
      'bad-list': [('list', '[1]')],
      'bad-json': [('object', 'x')],
      'text-reserved': [('text', ':/?#[]@!\$&\'()*+,;=-._~')],
      'text-percent': [('text', '%41%zz%4')],
      'mixed': [('text', 'one'), ('list', '["a","b"]'), ('object', '{"k":"v"}')],
    };
    final expansions = <Map<String, Object?>>[];
    for (final entry in parsed.entries) {
      final template = entry.value;
      if (template.variables.length > 8 || entry.key.length > 500) continue;
      for (final profile in profiles.entries) {
        final inputs = <String, McpUriTemplateInput>{};
        for (final (i, name) in template.variables.indexed) {
          final (kind, text) = profile.value[i % profile.value.length];
          inputs[name] = McpUriTemplateInput(text, kind: kindOf(kind));
        }
        expansions.add({
          'source': entry.key,
          'inputs': [for (final e in inputs.entries) {'name': e.key, 'text': e.value.text, 'kind': e.value.kind.name}],
          'result': outcome(template.expandInputs(inputs), (s) => s),
        });
      }
      // Only some of the variables are filled in.
      if (template.variables.length > 1) {
        final first = template.variables.first;
        expansions.add({
          'source': entry.key,
          'inputs': [{'name': first, 'text': 'x', 'kind': 'text'}],
          'result': outcome(template.expandInputs({first: const McpUriTemplateInput('x')}), (s) => s),
        });
      }
      expansions.add({
        'source': entry.key,
        'inputs': [{'name': 'not-a-variable', 'text': 'x', 'kind': 'text'}],
        'result': outcome(template.expandInputs({'not-a-variable': const McpUriTemplateInput('x')}), (s) => s),
      });
    }
    // Bounded output.
    final wide = parsed['{x}']!;
    for (final n in [4096, 2000]) {
      expansions.add({
        'source': '{x}',
        'inputs': [{'name': 'x', 'text': 'é' * n, 'kind': 'text', 'fill': true}],
        'result': outcome(wide.expandInputs({'x': McpUriTemplateInput('é' * n)}), (s) => s.length),
      });
    }
    final many = McpUriTemplate.parse(List.generate(60, (i) => '{v$i}').join()).valueOrNull!;
    expansions.add({
      'source': 'sixty',
      'inputs': 'all-4096',
      'result': outcome(
        many.expandInputs({for (final name in many.variables) name: McpUriTemplateInput('é' * 2048)}),
        (s) => s.length,
      ),
    });

    final session = _Session();
    final services = McpPrimitiveServices(
      session,
      McpNegotiation(
        era: NegotiatedEra.legacy,
        version: '2025-11-25',
        discovery: {
          'capabilities': {'resources': {}, 'prompts': {}, 'completions': {}},
        },
      ),
      isAuthorized: () => true,
    );

    // Resource and template lists, mapped the way the list screen shows them.
    final resourceLists = <Map<String, Object?>>[];
    final resourcePages = <(bool, Map<String, dynamic>)>[
      (false, {'resources': [{'uri': 'file:///a', 'name': 'a'}], 'nextCursor': 'c2'}),
      (false, {
        'resources': [
          {'uri': 'file:///b', 'name': 'b', 'title': 'B', 'description': 'd', 'mimeType': 'text/plain', 'size': 5.7},
        ],
      }),
      (false, {'resources': []}),
      (false, {'resources': null}),
      (false, {'resources': [{'uri': 'x'}]}),
      (false, {'resources': [{'uri': 'x', 'name': 3}]}),
      (false, {'resources': [{'uri': 'x', 'name': 'n', 'size': 'big'}]}),
      (false, {'resources': ['x']}),
      (false, {'resources': [], 'nextCursor': 5}),
      (false, {'resources': [], 'nextCursor': null}),
      (true, {'resourceTemplates': [{'uriTemplate': 'file:///{p}', 'name': 't'}], 'nextCursor': 'n'}),
      (true, {
        'resourceTemplates': [
          {'uriTemplate': 'file:///{p}', 'name': 't', 'title': 'T', 'description': 'd', 'mimeType': 'a/b'},
        ],
      }),
      (true, {'resourceTemplates': [{'name': 't'}]}),
      (true, {'resourceTemplates': 'x'}),
      (true, {'resources': []}),
    ];
    for (final (templatesList, reply) in resourcePages) {
      final sent = <(String, Map<String, dynamic>)>[];
      session.respond = (method, params) async {
        sent.add((method, params));
        return Result.success(reply);
      };
      final result = templatesList
          ? (await services.resources.templates(cursor: 'cur')).when(
              success: (page) => Result.success((page.items.map(McpResourceListEntry.template).toList(), page.nextCursor)),
              failure: Result<(List<McpResourceListEntry>, String?)>.failure,
            )
          : (await services.resources.list()).when(
              success: (page) => Result.success((page.items.map(McpResourceListEntry.resource).toList(), page.nextCursor)),
              failure: Result<(List<McpResourceListEntry>, String?)>.failure,
            );
      resourceLists.add({
        'templates': templatesList,
        'reply': reply,
        'sent': [for (final (m, p) in sent) {'method': m, 'params': p}],
        'result': outcome(result, (v) => {
          'items': [
            for (final e in v.$1) {'name': e.name, 'uri': e.uri, 'mimeType': e.mimeType, 'description': e.description},
          ],
          'nextCursor': v.$2,
        }),
      });
    }

    // Reading a resource.
    final reads = <Map<String, Object?>>[];
    final readCases = <(String, Map<String, dynamic>?)>[
      ('file:///a', {'contents': [{'uri': 'file:///a', 'mimeType': 'text/plain', 'text': 'hi'}]}),
      ('file:///a', {'contents': [{'uri': 'file:///a', 'blob': 'AA=='}]}),
      ('file:///a', {'contents': []}),
      ('file:///a', {'contents': [{'uri': 'file:///a', 'text': 't', 'blob': 'AA=='}]}),
      ('file:///a', {'contents': [{'uri': 'file:///a'}]}),
      ('file:///a', {'contents': [{'uri': 'file:///a', 'text': 'a'}, {'uri': 'file:///b', 'text': 'b', 'mimeType': 'x/y'}]}),
      ('file:///a', {'contents': [{'text': 'a'}]}),
      ('file:///a', {'contents': [{'uri': 'a', 'text': 5}]}),
      ('file:///a', {'contents': ['x']}),
      ('file:///a', {'contents': 'x'}),
      ('file:///a', {}),
      ('a://b', {'contents': [{'uri': 'a://b', 'text': 'é"\\/\n\t\u0001'}]}),
      ('', null),
      ('no scheme', null),
      ('x:', null),
      (':x', null),
      ('1a://x', null),
      ('a b://x', null),
      ('http://exa mple', null),
      ('file:///{x}', null),
      ('file:///x}', null),
      ('http://[::1', null),
      ('a://b%ZZ', null),
      ('mailto:someone@example.com', null),
      ('C:\\path', null),
      ('a+b.c-d://x', null),
    ];
    for (final (uri, reply) in readCases) {
      final sent = <Map<String, dynamic>>[];
      session.respond = (method, params) async {
        sent.add({'method': method, 'params': params});
        return Result.success(reply ?? {'contents': []});
      };
      final result = await services.resources.read(uri);
      reads.add({
        'uri': uri,
        'reply': reply,
        'sent': sent,
        'result': outcome(result, (value) => {
          'contents': plain(value),
          'rawText': pretty({'contents': value.map((item) => item.toJson()).toList()}),
        }),
      });
    }

    // Prompts.
    final prompts = <Map<String, Object?>>[];
    final promptPages = <List<Map<String, dynamic>>>[
      [
        {'prompts': [{'name': 'a'}], 'nextCursor': 'c2'},
        {
          'prompts': [
            {
              'name': 'b',
              'title': 'B',
              'description': 'd',
              'arguments': [
                {'name': 'x', 'title': 'X', 'description': 'dx', 'required': true},
                {'name': 'y'},
              ],
            },
          ],
        },
      ],
      [
        {'prompts': []},
      ],
      [
        {'prompts': [{'name': 'a'}, {'name': 'a'}]},
      ],
      [
        {
          'prompts': [
            {'name': 'a', 'arguments': [{'name': 'x'}, {'name': 'x'}]},
          ],
        },
      ],
      [
        {'prompts': [{'name': 'a', 'arguments': [{'title': 'no name'}]}]},
      ],
      [
        {'prompts': [{'name': 'a', 'arguments': [{'name': 'x', 'required': 'yes'}]}]},
      ],
      [
        {'prompts': [{'name': 'a', 'arguments': 'x'}]},
      ],
      [
        {'prompts': [{'name': 'a', 'arguments': null}]},
      ],
      [
        {'prompts': [{'description': 'no name'}]},
      ],
      [
        {'prompts': [{'name': 'a'}], 'nextCursor': 'c'},
        {'prompts': [{'name': 'b'}], 'nextCursor': 'c'},
      ],
      [
        {'prompts': 'x'},
      ],
    ];
    for (final pages in promptPages) {
      var index = 0;
      final sent = <Map<String, dynamic>>[];
      session.respond = (method, params) async {
        sent.add(params);
        return Result.success(pages[index < pages.length ? index++ : pages.length - 1]);
      };
      final result = await services.prompts.list();
      prompts.add({
        'pages': pages,
        'params': sent,
        'result': outcome(result, (v) => plain(v)),
      });
    }

    final promptDefs = <String, McpPrompt>{
      'plain': const McpPrompt(name: 'plain'),
      'args': const McpPrompt(
        name: 'args',
        arguments: [
          PromptArgument(name: 'req', required: true),
          PromptArgument(name: 'opt'),
        ],
      ),
      'blank': const McpPrompt(name: '  '),
    };
    final getCases = <(String, Map<String, String>, Map<String, dynamic>)>[
      ('plain', {}, {'messages': []}),
      ('plain', {}, {
        'description': 'A prompt',
        'messages': [
          {'role': 'user', 'content': {'type': 'text', 'text': 'hello'}},
          {'role': 'assistant', 'content': {'type': 'image', 'data': 'AA==', 'mimeType': 'image/png'}},
          {'role': 'user', 'content': {'type': 'audio', 'data': 'AA==', 'mimeType': 'audio/wav'}},
          {'role': 'assistant', 'content': {'type': 'resource', 'resource': {'uri': 'file:///a', 'text': 't'}}},
          {'role': 'user', 'content': {'type': 'resource_link', 'uri': 'file:///a', 'name': 'a', 'size': 5.5}},
        ],
      }),
      ('args', {'req': 'x'}, {'messages': []}),
      ('args', {'req': 'x', 'opt': 'y'}, {'messages': []}),
      ('args', {}, {'messages': []}),
      ('args', {'req': '   '}, {'messages': []}),
      ('args', {'opt': 'y'}, {'messages': []}),
      ('blank', {}, {'messages': []}),
      ('plain', {}, {'messages': [{'role': 'system', 'content': {'type': 'text', 'text': 'x'}}]}),
      ('plain', {}, {'messages': [{'role': 'user', 'content': {'type': 'video'}}]}),
      ('plain', {}, {'messages': [{'role': 'user'}]}),
      ('plain', {}, {'messages': ['x']}),
      ('plain', {}, {'messages': 'x'}),
      ('plain', {}, {}),
      ('plain', {}, {'description': 5, 'messages': []}),
      ('plain', {}, {'description': null, 'messages': []}),
    ];
    final gets = <Map<String, Object?>>[];
    for (final (name, args, reply) in getCases) {
      final sent = <Map<String, dynamic>>[];
      session.respond = (method, params) async {
        sent.add({'method': method, 'params': params});
        return Result.success(reply);
      };
      final result = await services.prompts.get(promptDefs[name]!, args);
      gets.add({
        'prompt': plain(promptDefs[name]),
        'arguments': args,
        'reply': reply,
        'sent': sent,
        'result': outcome(result, (v) => {
          'description': v.description,
          'messages': plain(v.messages),
          'rawText': pretty({
            'description': v.description,
            'messages': v.messages.map((m) => m.toJson()).toList(),
          }),
        }),
      });
    }

    // Completions.
    final completions = <Map<String, Object?>>[];
    final replies = <Map<String, dynamic>>[
      {'completion': {'values': ['a', 'b'], 'total': 5, 'hasMore': true}},
      {'completion': {'values': []}},
      {'completion': {'values': ['']}},
      {'completion': {'values': ['a'], 'total': -1}},
      {'completion': {'values': ['a'], 'total': 1.5}},
      {'completion': {'values': ['a'], 'hasMore': 'yes'}},
      {'completion': {'values': [1]}},
      {'completion': {'values': 'a'}},
      {'completion': {}},
      {'completion': 'x'},
      {},
      {'resultType': 'input_required', 'completion': {'values': []}},
      {'resultType': 'complete', 'completion': {'values': ['ok']}},
      {'resultType': null, 'completion': {'values': ['ok']}},
      {'completion': {'values': List.generate(100, (i) => 'v$i')}},
      {'completion': {'values': List.generate(101, (i) => 'v$i')}},
      {'completion': {'values': ['a' * 4096]}},
      {'completion': {'values': ['a' * 4097]}},
      {'completion': {'values': ['é' * 2048]}},
      {'completion': {'values': ['é' * 2049]}},
      {'completion': {'values': List.generate(17, (i) => 'a' * 4096)}},
      {'completion': {'values': List.generate(16, (i) => 'a' * 4096)}},
    ];
    for (final reply in replies) {
      session.respond = (method, params) async => Result.success(reply);
      final result = await services.resources.completeTemplate(
        'file:///{a}/{b}',
        'a',
        {'a': const McpUriTemplateInput('x')},
      );
      completions.add({
        'reply': reply.toString().length > 300 ? null : reply,
        if (reply.toString().length > 300) 'replyFill': reply.toString().length,
        'result': outcome(result, (c) => {'values': c.values.length, 'first': c.values.firstOrNull?.length, 'total': c.total, 'hasMore': c.hasMore}),
        if (reply.toString().length <= 300)
          'values': outcome(result, (c) => c.values),
      });
    }

    final templateCompletion = <Map<String, Object?>>[];
    final tcCases = <(String, String, Map<String, McpUriTemplateInput>)>[
      ('file:///{a}/{b}', 'a', {'a': const McpUriTemplateInput('x')}),
      ('file:///{a}/{b}', 'a', {'a': const McpUriTemplateInput('x'), 'b': const McpUriTemplateInput('y')}),
      ('file:///{a}/{b}', 'a', {'a': const McpUriTemplateInput('x'), 'b': const McpUriTemplateInput('["l"]', kind: McpUriTemplateInputKind.list)}),
      ('file:///{a}/{b}', 'a', {'a': const McpUriTemplateInput('["l"]', kind: McpUriTemplateInputKind.list)}),
      ('file:///{a}/{b}', 'a', {'b': const McpUriTemplateInput('y')}),
      ('file:///{a}/{b}', 'c', {'c': const McpUriTemplateInput('x')}),
      ('file:///{a}/{b}', 'a', {'a': const McpUriTemplateInput('x'), 'zz': const McpUriTemplateInput('y')}),
      ('file:///{a', 'a', {'a': const McpUriTemplateInput('x')}),
      ('file:///{a}/{b}', 'a', {'a': const McpUriTemplateInput('x'), 'b': const McpUriTemplateInput('[1]', kind: McpUriTemplateInputKind.list)}),
      ('file:///{a}/{b}', 'a', {'a': McpUriTemplateInput('é' * 2049)}),
      ('file:///{a}', 'a', {'a': const McpUriTemplateInput('')}),
    ];
    for (final (source, name, inputs) in tcCases) {
      final sent = <Map<String, dynamic>>[];
      session.respond = (method, params) async {
        sent.add({'method': method, 'params': params});
        return Result.success({'completion': {'values': ['s']}});
      };
      final result = await services.resources.completeTemplate(source, name, inputs);
      templateCompletion.add({
        'source': source,
        'name': name,
        'inputs': [for (final e in inputs.entries) {'name': e.key, 'text': e.value.text.length > 500 ? 'x' * 4098 : e.value.text, 'kind': e.value.kind.name}],
        'sent': sent,
        'result': outcome(result, (c) => c.values),
      });
    }

    final promptCompletion = <Map<String, Object?>>[];
    final pcCases = <(McpPrompt, String, Map<String, String>)>[
      (promptDefs['args']!, 'req', {}),
      (promptDefs['args']!, 'req', {'req': 'x'}),
      (promptDefs['args']!, 'req', {'req': 'x', 'opt': 'y'}),
      (promptDefs['args']!, 'opt', {'req': 'x', 'opt': 'y'}),
      (promptDefs['args']!, 'zz', {}),
      (promptDefs['args']!, ' ', {}),
      (promptDefs['args']!, 'req', {'zz': 'x'}),
      (promptDefs['blank']!, 'req', {}),
      (const McpPrompt(name: 'dup', arguments: [PromptArgument(name: 'a'), PromptArgument(name: 'a')]), 'a', {}),
      (promptDefs['args']!, 'req', {'req': 'a' * 4096}),
      (promptDefs['args']!, 'req', {'req': 'a' * 4097}),
      (promptDefs['args']!, 'req', {'req': 'é' * 2049}),
      (promptDefs['args']!, 'req', {'opt': 'é' * 2049}),
      (McpPrompt(name: 'big', arguments: [for (var i = 0; i < 65; i++) PromptArgument(name: 'a$i')]), 'a0', {for (var i = 0; i < 65; i++) 'a$i': 'x'}),
      (McpPrompt(name: 'big', arguments: [for (var i = 0; i < 64; i++) PromptArgument(name: 'a$i')]), 'a0', {for (var i = 0; i < 64; i++) 'a$i': 'x' * 1100}),
      (McpPrompt(name: 'big', arguments: [for (var i = 0; i < 64; i++) PromptArgument(name: 'a$i')]), 'a0', {for (var i = 0; i < 64; i++) 'a$i': 'x' * 1000}),
      (McpPrompt(name: 'n' * 4097), 'a', {}),
    ];
    for (final (prompt, name, args) in pcCases) {
      final sent = <Map<String, dynamic>>[];
      session.respond = (method, params) async {
        sent.add({'method': method, 'params': params});
        return Result.success({'completion': {'values': ['s']}});
      };
      final result = await services.prompts.complete(prompt, name, args);
      promptCompletion.add({
        'prompt': plain(prompt),
        'name': name,
        'arguments': {for (final e in args.entries) e.key: e.value.length > 200 ? {'fill': e.value.length, 'char': e.value.substring(0, 1)} : e.value},
        'sent': sent.map((s) => (s['params'] as Map).toString().length > 3000 ? {'method': s['method'], 'long': true} : s).toList(),
        'result': outcome(result, (c) => c.values),
      });
    }

    // Capability checks.
    final noCapabilities = McpPrimitiveServices(
      session,
      McpNegotiation(era: NegotiatedEra.legacy, version: '2025-11-25', discovery: {'capabilities': {'tools': {}, 'resources': true}}),
      isAuthorized: () => true,
    );
    final capabilities = <String, Object?>{
      'resourcesList': outcome(await noCapabilities.resources.list(), (v) => v.items.length),
      'promptsList': outcome(await noCapabilities.prompts.list(), (v) => v.length),
    };

    final exportNames = <Map<String, Object?>>[
      for (final mime in [
        null,
        'image/png',
        'IMAGE/PNG ; x=y',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'image/bmp',
        'application/pdf',
        'audio/wav',
        'audio/x-wav',
        'audio/mpeg',
        'audio/ogg',
        'audio/flac',
        'text/plain',
        'application/octet-stream',
        '',
        ' ',
      ])
        {'mimeType': mime, 'name': McpResourceExportService.suggestedName(ResourceContents(uri: 'a://b', mimeType: mime, blob: 'AA=='))},
    ];

    final out = File('migration/fixtures/mcp_8f.json');
    out.parent.createSync(recursive: true);
    out.writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({
        'templates': templates,
        'inputs': inputCases,
        'expansions': expansions,
        'resourceLists': resourceLists,
        'reads': reads,
        'prompts': prompts,
        'gets': gets,
        'completions': completions,
        'templateCompletion': templateCompletion,
        'promptCompletion': promptCompletion,
        'capabilities': capabilities,
        'exportNames': exportNames,
      }),
    );
  });
}
