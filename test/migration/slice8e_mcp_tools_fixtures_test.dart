// Exports MCP tool schema forms, output diagnostics and tool result decoding (slice 8e).
// Run: flutter test test/migration/slice8e_mcp_tools_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/mcp_lab/mcp_lab.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_output_diagnostics.dart';
import 'package:api_caffeine/modules/mcp_lab/services/mcp_resource_preview.dart';
import 'package:api_caffeine/modules/mcp_lab/services/schema_form_values.dart';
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

/// A picked variant is `{"$variant": index, "value": ...}` in the Tauri app.
Object? wrap(Object? value) {
  if (value is SchemaVariantValue) return {r'$variant': value.index, 'value': wrap(value.value)};
  if (value is Map) return {for (final e in value.entries) e.key as String: wrap(e.value)};
  if (value is List) return value.map(wrap).toList();
  return value;
}

Object? unwrap(Object? value) {
  if (value is Map) {
    if (value.length == 2 && value[r'$variant'] is int && value.containsKey('value')) {
      return SchemaVariantValue(value[r'$variant'] as int, unwrap(value['value']));
    }
    return {for (final e in value.entries) e.key as String: unwrap(e.value)};
  }
  if (value is List) return value.map(unwrap).toList();
  return value;
}

Map<String, Object?> specJson(FormSpec spec) => {
  'type': switch (spec.type) {
    SchemaFieldType.nullValue => 'null',
    final other => other.name,
  },
  'title': spec.title,
  'description': spec.description,
  'properties': [
    for (final e in spec.properties.entries) {'name': e.key, 'spec': specJson(e.value)},
  ],
  'required': spec.required.toList(),
  'items': spec.items == null ? null : specJson(spec.items!),
  'enumValues': spec.enumValues,
  'hasDefault': spec.hasDefault,
  'defaultValue': spec.defaultValue,
  'additionalProperties': spec.additionalProperties,
  'variants': spec.variants.map(specJson).toList(),
  'exclusive': spec.exclusive,
  'initial': wrap(const SchemaFormValues().initial(spec)),
};

Map<String, Object?> plan(Map<String, dynamic> schema) {
  final built = const SchemaFormBuilder().build(schema);
  return switch (built) {
    RawJsonOnly(:final reason) => {'kind': 'raw', 'reason': reason},
    final FormSpec spec => {
      'kind': 'form',
      'spec': specJson(spec),
    },
    _ => throw StateError('unreachable'),
  };
}

Map<String, Object?> arguments(Map<String, dynamic> schema, Object? input, bool coerce) {
  final built = const SchemaFormBuilder().build(schema);
  if (built is! FormSpec) return {'plan': 'raw'};
  final result = const SchemaFormBuilder().arguments(built, unwrap(input), coerce: coerce);
  return switch (result) {
    Success(:final value) => {'ok': value},
    Err(:final failure) when failure is SchemaArgumentFailure => {'fields': failure.fields},
    Err(:final failure) when failure is McpCoded => {
      'error': failure.message,
      'code': (failure as McpCoded).code.wireValue,
    },
    Err(:final failure) => {'error': failure.message},
  };
}

final _object = <String, dynamic>{
  'type': 'object',
  'additionalProperties': false,
  'required': ['count', 'enabled', 'profile'],
  'properties': {
    'count': {'type': 'integer', 'default': 2},
    'enabled': {'type': 'boolean'},
    'profile': {
      'type': 'object',
      'required': ['city'],
      'properties': {
        'city': {'type': 'string', 'title': 'City', 'description': 'Where'},
      },
    },
    'tags': {
      'type': 'array',
      'items': {
        'type': 'string',
        'enum': ['a', 'b'],
      },
    },
  },
};

final _oneOf = <String, dynamic>{
  'type': 'object',
  'oneOf': [
    {
      'type': 'object',
      'title': 'A',
      'required': ['a'],
      'properties': {
        'a': {'type': 'integer'},
      },
    },
    {
      'type': 'object',
      'required': ['b'],
      'properties': {
        'b': {'type': 'string'},
      },
    },
  ],
};

final _anyOf = <String, dynamic>{
  'anyOf': [
    {'type': 'object'},
    {'type': 'object'},
  ],
};

Map<String, dynamic> _deep(int levels) {
  Map<String, dynamic> deep = {'type': 'string'};
  for (var i = 0; i < levels; i++) {
    deep = {
      'type': 'object',
      'properties': {'child': deep},
    };
  }
  return deep;
}

void main() {
  test('export MCP tool fixtures', () async {
    final schemas = <Map<String, dynamic>>[
      _object,
      _oneOf,
      _anyOf,
      {'type': 'object'},
      {},
      {
        r'$defs': {
          'a/b~c': {'type': 'integer'},
          'pct': {'type': 'string'},
        },
        'type': 'object',
        'properties': {
          'value': {r'$ref': r'#/$defs/a~1b~0c'},
          'other': {r'$ref': r'#/$defs/pct'},
        },
      },
      {r'$ref': 'https://invalid.test/schema'},
      {r'$ref': '#'},
      {r'$ref': r'#/$defs/missing'},
      {r'$ref': '#anchor'},
      {
        r'$defs': {
          'x': {'type': 'string'},
        },
        r'$ref': r'#/$defs/x',
        'description': 'siblings are allowed',
      },
      {r'$ref': '#/\$defs/x', 'type': 'string'},
      for (final key in ['minimum', 'pattern', 'allOf', 'unevaluatedProperties', 'format'])
        {'type': 'object', key: 1},
      {
        'type': ['object', 'null'],
      },
      {'type': 'object', 'title': 1},
      {'type': 'object', 'required': null},
      {'type': 'object', 'properties': null},
      {'type': 'object', 'additionalProperties': {'type': 'string'}},
      {'type': 'object', 'additionalProperties': null},
      {'type': 'object', 'required': ['x']},
      {'type': 'object', 'required': [1]},
      {'type': 'string', 'properties': {}},
      {'type': 'object', 'properties': {'a': true}},
      {'type': 'object', 'properties': {'a': {'type': 'array'}}},
      {'type': 'object', 'properties': {'a': {'type': 'string', 'enum': []}}},
      {'type': 'object', 'properties': {'a': {'type': 'string', r'$id': 'nested'}}},
      {r'$id': 'root', 'type': 'object'},
      {r'$schema': 'https://json-schema.org/draft/2020-12/schema', 'type': 'object'},
      {r'$schema': 'http://json-schema.org/draft-07/schema#', 'type': 'object'},
      {'oneOf': []},
      {'oneOf': [{'type': 'object'}], 'anyOf': [{'type': 'object'}]},
      {'oneOf': [{'type': 'string'}]},
      {'type': 'string', 'oneOf': [{'type': 'object'}]},
      {'oneOf': [{'type': 'object'}], 'properties': {}},
      {
        'type': 'object',
        'properties': {
          'n': {'type': 'null'},
          'i': {
            'type': 'integer',
            'enum': [1],
          },
          'x': {'type': 'number', 'default': 1.5},
          'o': {
            'type': 'object',
            'default': {'k': [1, 2.0, 'x', null, true]},
            'properties': {
              'k': {'type': 'array', 'items': {'type': 'number'}},
            },
          },
          'v': _oneOf,
        },
      },
      _deep(40),
      _deep(31),
      {
        'type': 'object',
        'properties': {
          'e': {
            'type': 'string',
            'enum': ['a', 1, null, [1, 2], {'k': 1}],
          },
          'mode': {
            'type': 'string',
            'enum': ['fast', 'slow'],
            'default': 'slow',
          },
        },
      },
    ];
    final plans = [
      for (final schema in schemas) {'schema': schema, 'plan': plan(schema)},
    ];

    final inputs = <(Map<String, dynamic>, Object?, bool)>[
      (_object, {'count': '0', 'enabled': 'false', 'profile': {'city': 'Cairo'}, 'tags': '["a","b"]'}, true),
      (_object, {'count': '0', 'enabled': 'false', 'profile': {'city': 'Cairo'}, 'tags': '["a","b"]'}, false),
      (_object, {'count': '', 'enabled': 'wrong', 'profile': {}, 'tags': ['invalid'], 'extra': 'secret'}, true),
      (_object, {'count': 3, 'enabled': true, 'profile': {'city': ''}}, true),
      (_object, {'count': 3, 'enabled': true, 'profile': {'city': ''}}, false),
      (_object, {'count': 3.0, 'enabled': true, 'profile': {'city': 'x'}}, false),
      (_object, {'count': 3.5, 'enabled': true, 'profile': {'city': 'x'}}, false),
      (_object, {'count': 3, 'enabled': true}, false),
      (_object, '{"count":1,"enabled":false,"profile":{"city":"x"}}', false),
      (_object, '{', false),
      (_object, '[]', false),
      (_object, 'x' * (256 * 1024 + 1), false),
      (_object, 'null', false),
      (_object, [], false),
      (_object, {'count': 1, 'enabled': true, 'profile': {'city': 'x'}, 'tags': 'not json'}, true),
      (_oneOf, {r'$variant': 0, 'value': {'a': '2'}}, true),
      (_oneOf, {r'$variant': 1, 'value': {'b': 'x'}}, true),
      (_oneOf, {r'$variant': 0, 'value': {'a': 2, 'b': 'both'}}, false),
      (_oneOf, {r'$variant': 10, 'value': {}}, false),
      (_oneOf, {r'$variant': -1, 'value': {}}, false),
      (_oneOf, {'a': 2, 'b': 'both'}, false),
      (_oneOf, {'a': 2}, false),
      (_oneOf, {'b': 'x'}, false),
      (_oneOf, {}, false),
      (_anyOf, {r'$variant': 1, 'value': {'a': 1}}, false),
      (_anyOf, {'a': 1}, false),
      (
        {
          'type': 'object',
          'properties': {
            'n': {'type': 'null'},
            'i': {'type': 'integer', 'enum': [1]},
            'e': {
              'type': 'string',
              'enum': ['a', 1, null, [1, 2], {'k': 1}],
            },
          },
        },
        {'n': null, 'i': 1.0},
        false,
      ),
      (
        {
          'type': 'object',
          'properties': {
            'i': {'type': 'integer', 'enum': [1]},
          },
        },
        {'i': 1.5},
        false,
      ),
      (
        {
          'type': 'object',
          'properties': {
            'e': {
              'type': 'object',
              'enum': [{'k': 1}],
            },
            'l': {
              'type': 'array',
              'items': {'type': 'integer'},
              'enum': [[1, 2]],
            },
          },
        },
        {'e': {'k': 1.0}, 'l': [1, 2]},
        false,
      ),
      (
        {
          'type': 'object',
          'required': ['name'],
          'properties': {
            'name': {'type': 'string'},
          },
        },
        {'name': ''},
        true,
      ),
      (
        {
          'type': 'object',
          'required': ['name'],
          'properties': {
            'name': {'type': 'string'},
          },
        },
        {'name': ''},
        false,
      ),
      (
        {
          'type': 'object',
          'properties': {
            'name': {'type': 'string', 'default': 'value'},
          },
        },
        {},
        false,
      ),
      (
        {
          'type': 'object',
          'additionalProperties': true,
          'properties': {
            'a': {'type': 'string'},
          },
        },
        {'a': 'x', 'free': {'nested': [1, 2, {'deep': null}]}},
        false,
      ),
      (
        {
          'type': 'object',
          'properties': {
            'a': {'type': 'number'},
            'b': {'type': 'boolean'},
            'c': {'type': 'null'},
          },
        },
        {'a': '1.5', 'b': 'true', 'c': 'null'},
        true,
      ),
      (
        {
          'type': 'object',
          'properties': {
            'a': {'type': 'number'},
          },
        },
        {'a': 'abc'},
        true,
      ),
    ];
    final argumentCases = [
      for (final (schema, input, coerce) in inputs)
        {'schema': schema, 'input': input, 'coerce': coerce, 'result': arguments(schema, input, coerce)},
    ];

    final restores = <Map<String, Object?>>[];
    for (final (schema, value) in <(Map<String, dynamic>, Object?)>[
      (_oneOf, {'b': 'x'}),
      (_oneOf, {'a': 1}),
      (_oneOf, {'nothing': true}),
      (_object, {'count': 1, 'enabled': true, 'profile': {'city': 'x'}, 'tags': ['a'], 'extra': 1}),
      (
        {
          'type': 'object',
          'properties': {'v': _oneOf, 'list': {'type': 'array', 'items': _oneOf}},
        },
        {'v': {'a': 2}, 'list': [{'b': 'x'}, {'a': 1}]},
      ),
    ]) {
      final built = const SchemaFormBuilder().build(schema) as FormSpec;
      restores.add({'schema': schema, 'value': value, 'restored': wrap(const SchemaFormValues().restore(built, value))});
    }

    final outputSchema = {
      'type': 'object',
      'required': ['n'],
      'additionalProperties': false,
      'properties': {
        'n': {'type': 'integer'},
      },
    };
    final diagnostics = <Map<String, Object?>>[];
    for (final (schema, structured, present, complete) in <(Map<String, dynamic>?, Object?, bool, bool)>[
      (null, null, false, true),
      (outputSchema, {'n': 3}, true, true),
      (outputSchema, {'n': '3'}, true, true),
      (outputSchema, null, false, true),
      (outputSchema, null, true, true),
      (outputSchema, '{"n":3}', true, true),
      (outputSchema, {'other': 1}, true, true),
      (outputSchema, {'n': 3}, true, false),
      ({'type': 'object', 'patternProperties': {}}, {}, true, true),
      ({r'$ref': 'https://invalid.test/schema'}, {}, true, true),
      (_object, {'count': 1}, true, true),
    ]) {
      final result = await diagnoseMcpOutput(schema, structured, present: present, complete: complete);
      diagnostics.add({
        'schema': schema,
        'structured': structured,
        'present': present,
        'complete': complete,
        'result': {
          'status': result.status.name,
          'message': result.message,
          'fields': [for (final e in result.fields.entries) {'path': e.key, 'message': e.value}],
        },
      });
    }

    final session = _Session();
    final services = McpPrimitiveServices(
      session,
      McpNegotiation(
        era: NegotiatedEra.legacy,
        version: '2025-11-25',
        discovery: {
          'capabilities': {'tools': {}},
        },
      ),
      isAuthorized: () => true,
    );
    Map<String, Object?> failure(Object failure) => {
      'message': (failure as dynamic).message,
      'code': failure is McpCoded ? failure.code.wireValue : null,
    };

    final calls = <Map<String, Object?>>[];
    for (final reply in <Map<String, dynamic>>[
      {'content': [{'type': 'text', 'text': 'hi'}]},
      {'content': [{'type': 'text', 'text': 'boom'}], 'isError': true},
      {'content': [], 'structuredContent': {'n': 1}},
      {'structuredContent': null},
      {'resultType': 'input_required', 'content': 7},
      {'resultType': 'task', 'taskId': 't'},
      {'resultType': 'complete', 'content': [{'type': 'image', 'data': 'AA==', 'mimeType': 'image/png'}]},
      {'resultType': null, 'content': null, 'isError': null},
      {'resultType': 'later'},
      {'resultType': 3},
      {'content': 'text'},
      {'content': ['text']},
      {'content': [{'type': 'video'}]},
      {'content': [{'type': 'text'}]},
      {'content': [{'type': 'image', 'data': 'AA=='}]},
      {'content': [{'type': 'audio', 'data': 'AA==', 'mimeType': 'audio/wav'}]},
      {'isError': 'yes'},
      {
        'content': [
          {'type': 'resource_link', 'uri': 'file:///a', 'name': 'a', 'size': 5.9, 'title': 't', 'mimeType': 'text/plain'},
          {'type': 'resource_link', 'uri': 'file:///b', 'name': 'b'},
          {'type': 'resource', 'resource': {'uri': 'file:///c', 'text': 'body', 'mimeType': 'text/plain'}},
          {'type': 'resource', 'resource': {'uri': 'file:///d', 'blob': 'AA=='}},
          {'type': 'resource', 'resource': {'text': 'no uri'}},
          {'type': 'text', 'text': 'extra fields are ignored', 'annotations': {'audience': ['user']}},
        ],
      },
      {'content': [{'type': 'resource_link', 'uri': 'file:///a', 'name': 'a', 'size': 'big'}]},
    ]) {
      session.respond = (_, _) async => Result.success(reply);
      final result = await services.tools.call('t', {});
      calls.add({
        'raw': reply,
        'result': switch (result) {
          Success(:final value) => {
            'ok': {
              'resultType': value.result.resultType.name,
              'isError': value.result.isError,
              'hasStructuredContent': value.raw.containsKey('structuredContent'),
              'notice': value.notice,
              'content': jsonDecode(jsonEncode(value.result.content)),
            },
          },
          Err(failure: final f) => {'error': failure(f)},
        },
      });
    }

    final lists = <Map<String, Object?>>[];
    final pageSets = <List<Map<String, dynamic>>>[
      [
        {'tools': [{'name': 'a', 'inputSchema': {'type': 'object'}}], 'nextCursor': 'c2'},
        {
          'tools': [
            {
              'name': 'b',
              'title': 'B',
              'description': 'd',
              'inputSchema': {'type': 'object'},
              'outputSchema': {'type': 'object'},
              'annotations': {'readOnlyHint': true, 'destructiveHint': false, 'title': 'ann'},
            },
          ],
        },
      ],
      [
        {'tools': [{'name': 'a', 'inputSchema': {'type': 'object'}}]},
      ],
      [
        {'tools': [{'name': 'a', 'inputSchema': {'type': 'object'}}], 'nextCursor': 'c'},
        {'tools': [{'name': 'b', 'inputSchema': {'type': 'object'}}], 'nextCursor': 'c'},
      ],
      [
        {'tools': [{'name': 'a', 'inputSchema': {'type': 'object'}}], 'nextCursor': 'x'},
        {'tools': [{'name': 'a', 'inputSchema': {'type': 'object'}}]},
      ],
      [
        {'tools': null},
      ],
      [
        {'tools': [], 'nextCursor': 4},
      ],
      [
        {'tools': [{'name': 'a'}]},
      ],
      [
        {'tools': [{'name': 'a', 'inputSchema': []}]},
      ],
      [
        {'tools': [{'name': 3, 'inputSchema': {}}]},
      ],
      [
        {'tools': [{'name': 'a', 'inputSchema': {}, 'annotations': {'readOnlyHint': 'yes'}}]},
      ],
      [
        {'tools': ['a']},
      ],
    ];
    for (final pages in pageSets) {
      var index = 0;
      final sent = <Map<String, dynamic>>[];
      session.respond = (method, params) async {
        sent.add(params);
        return Result.success(pages[index < pages.length ? index++ : pages.length - 1]);
      };
      final result = await services.tools.list();
      lists.add({
        'pages': pages,
        'params': sent,
        'result': switch (result) {
          Success(:final value) => {'ok': jsonDecode(jsonEncode(value))},
          Err(failure: final f) => {'error': failure(f)},
        },
      });
    }

    final previews = <Map<String, Object?>>[];
    final contents = <ResourceContents>[
      const ResourceContents(uri: 'a://1', mimeType: 'image/png', blob: 'AID/AA=='),
      const ResourceContents(uri: 'a://2', mimeType: 'application/octet-stream', blob: 'AID/AA=='),
      ResourceContents(uri: 'a://3', mimeType: 'image/png', blob: base64Encode(List<int>.filled(8 * 1024 * 1024 + 1, 0))),
      ResourceContents(uri: 'a://3b', mimeType: 'image/png', blob: base64Encode(List<int>.filled(8 * 1024 * 1024, 0))),
      const ResourceContents(uri: 'a://4', mimeType: 'application/problem+json; charset=utf-8', text: '{"ok":true,"n":[1,2.5,1e3]}'),
      const ResourceContents(uri: 'a://5', mimeType: 'application/json', text: '{invalid'),
      const ResourceContents(uri: 'a://6', mimeType: 'text/plain', text: '{"ok":true}'),
      const ResourceContents(uri: 'a://7', text: 'no mime'),
      const ResourceContents(uri: 'a://8', mimeType: ' APPLICATION/JSON ; x=y', text: '[]'),
      const ResourceContents(uri: 'a://9', blob: '***'),
      const ResourceContents(uri: 'a://10', blob: ''),
      const ResourceContents(uri: 'a://11', mimeType: 'image/svg+xml', blob: 'AA=='),
      const ResourceContents(uri: 'a://12', mimeType: 'IMAGE/JPEG', blob: 'AA'),
      const ResourceContents(uri: 'a://13', blob: 'AA='),
      const ResourceContents(uri: 'a://14', blob: 'A'),
      const ResourceContents(uri: 'a://15', blob: 'AAA'),
      const ResourceContents(uri: 'a://16', blob: 'AA==AA=='),
      const ResourceContents(uri: 'a://17', blob: ' AA=='),
      const ResourceContents(uri: 'a://18', blob: 'AA==\n'),
      const ResourceContents(uri: 'a://19', blob: '-_-_'),
      const ResourceContents(uri: 'a://20', blob: '+/+/'),
      const ResourceContents(uri: 'a://21', blob: 'AA==='),
      const ResourceContents(uri: 'a://22', blob: 'AAA=A'),
      const ResourceContents(uri: 'a://23', blob: 'A\u00e9AA'),
      const ResourceContents(uri: 'a://24', blob: 'AB=='),
    ];
    for (final item in contents) {
      final preview = await prepareMcpResourcePreview(item);
      final big = (item.blob?.length ?? 0) > 1000;
      previews.add({
        'contents': big ? {'uri': item.uri, 'mimeType': item.mimeType, 'fill': item.blob!.length} : jsonDecode(jsonEncode(item)),
        'result': {
          'text': preview.text,
          'json': preview.json,
          'byteLength': preview.byteLength,
          'notice': preview.notice,
          'image': preview.imageBytes != null,
        },
      });
    }

    final out = File('migration/fixtures/mcp_8e.json');
    out.parent.createSync(recursive: true);
    out.writeAsStringSync(
      const JsonEncoder.withIndent(' ').convert({
        'plans': plans,
        'arguments': argumentCases,
        'restores': restores,
        'diagnostics': diagnostics,
        'calls': calls,
        'lists': lists,
        'previews': previews,
      }),
    );
  });
}
