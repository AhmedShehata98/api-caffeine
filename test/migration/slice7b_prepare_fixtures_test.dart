// Writes migration/fixtures/pipeline_7b_prepare.json from the running Dart code. Run:
//   flutter test test/migration/slice7b_prepare_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_url.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preparer.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';
import 'package:flutter_test/flutter_test.dart';

class _Transport implements HttpRequestRepository {
  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) => throw UnimplementedError();
}

Map<String, Map<String, Object?>> responses() => {
  's1': {
    'status': 200,
    'headers': {'Content-Type': 'application/json', 'X-Trace': 't-1'},
    'body': {
      'token': 'abc',
      'items': [
        {'id': 1},
        {'id': 2.5},
      ],
      'n': null,
      'big': 1e21,
      'tiny': 1.5e-7,
      'whole': 3.0,
      'text': 'line\nbreak "q" \u00e9 \u2028',
      'nested': {'a': 1, 'b': [true, null]},
    },
    'text': 'raw text',
  },
  's2': {
    'status': 404,
    'headers': {'X-Id': '7'},
    'body': [1, 2, 3],
    'text': 'x',
  },
};

const environment = {
  'baseUrl': 'https://api.test',
  'token': 'tok en',
  'A': '1',
  'path': '/v1/items',
  'nested': '{{A}}-x',
  'full': 'https://full.test/a?b=1',
};

KeyValue kv(Map<String, Object?> j) => KeyValue(
  key: j['key']! as String,
  value: j['value']! as String,
  enabled: j['enabled'] as bool? ?? true,
);

HttpRequestDraft draftOf(Map<String, Object?> j) {
  final auth = j['auth'] as Map<String, Object?>?;
  final body = j['body'] as Map<String, Object?>?;
  return HttpRequestDraft(
    method: HttpMethod.values.firstWhere((m) => m.label == (j['method'] ?? 'GET')),
    url: j['url']! as String,
    params: [for (final p in (j['params'] as List? ?? [])) kv(p as Map<String, Object?>)],
    headers: [for (final p in (j['headers'] as List? ?? [])) kv(p as Map<String, Object?>)],
    auth: switch (auth?['type']) {
      'bearer' => RequestAuth.bearer(token: auth!['token']! as String),
      'basic' => RequestAuth.basic(
        username: auth!['username']! as String,
        password: auth['password']! as String,
      ),
      'apiKey' => RequestAuth.apiKey(
        name: auth!['name']! as String,
        value: auth['value']! as String,
        location: ApiKeyLocation.values.byName(auth['location']! as String),
      ),
      _ => const RequestAuth.none(),
    },
    body: body == null
        ? const RequestBody()
        : RequestBody(
            type: BodyType.values.byName(body['type']! as String),
            text: (body['text'] as String?) ?? '',
            fields: [for (final f in (body['fields'] as List? ?? [])) kv(f as Map<String, Object?>)],
          ),
  );
}

Map<String, Object?> ov(String kind, String op, {String? key, Object? value, bool hasValue = true}) => {
  'target': {'kind': kind, if (key != null) 'key': key},
  'operation': op,
  if (op == 'set' && hasValue) 'value': value,
};

Map<String, Object?> lit(Object? v) => {'kind': 'literal', 'value': v};
Map<String, Object?> tpl(String t) => {'kind': 'template', 'text': t};
Map<String, Object?> ref(String stepId, List<Object> path) => {
  'kind': 'reference',
  'source': 'step',
  'stepId': stepId,
  'path': path,
};

void main() {
  test('write pipeline 7b prepare fixtures', () {
    final preparer = PipelineRequestPreparer(
      HeadlessRequestService(_Transport(), ResponseSchemaWorker()),
    );
    final resolver = PipelineValueResolver(
      environment: environment,
      responses: responses(),
    );

    final drafts = <Map<String, Object?>>[
      {'method': 'GET', 'url': '{{baseUrl}}/items?x=1&y=2#frag'},
      {'method': 'GET', 'url': '{{baseUrl}}{{path}}'},
      {
        'method': 'POST',
        'url': 'https://api.test/items?token={{MISSING}}&x=1&x=2&a%20b=c+d',
        'headers': [
          {'key': 'X-Keep', 'value': 'k', 'enabled': true},
          {'key': 'x-trace', 'value': 'old', 'enabled': true},
          {'key': 'Content-Type', 'value': 'application/xml', 'enabled': true},
        ],
        'auth': {'type': 'bearer', 'token': '{{token}}'},
        'body': {'type': 'json', 'text': '{"a":"{{A}}"}', 'fields': []},
      },
      {
        'method': 'POST',
        'url': 'https://api.test/form',
        'body': {
          'type': 'formData',
          'text': '',
          'fields': [
            {'key': 'f', 'value': '{{A}}', 'enabled': true},
          ],
        },
      },
      {
        'method': 'PUT',
        'url': 'https://api.test/raw',
        'body': {'type': 'raw', 'text': 'plain {{A}}', 'fields': []},
      },
      {'method': 'DELETE', 'url': 'https://api.test/none'},
      {'method': 'GET', 'url': '{{missing}}/items'},
      {'method': 'GET', 'url': 'https://api.test/q?a=1&b={{A}}&a=2#h?x&y'},
      {'method': 'GET', 'url': 'https://api.test/#frag?a=1'},
      {'method': 'GET', 'url': 'https://api.test/q?'},
      {'method': 'GET', 'url': 'https://api.test/q?%zz=1&ok=2'},
    ];

    final overrideSets = <String, List<Map<String, Object?>>>{
      'none': [],
      'urlLiteral': [ov('url', 'set', value: lit('https://other.test/p?z=9'))],
      'urlTemplate': [ov('url', 'set', value: tpl('{{full}}'))],
      'urlRef': [
        ov('url', 'set', value: ref('s1', ['body', 'token'])),
      ],
      'urlNotString': [ov('url', 'set', value: lit(5))],
      'urlRemove': [ov('url', 'remove')],
      'urlNoValue': [ov('url', 'set', hasValue: false)],
      'urlBadScheme': [ov('url', 'set', value: lit('ftp://x.test/'))],
      'urlNoHost': [ov('url', 'set', value: lit('https:///path'))],
      'urlRelative': [ov('url', 'set', value: lit('/just/path'))],
      'urlSpaces': [ov('url', 'set', value: lit('  https://sp.test/a b  '))],
      'urlUpper': [ov('url', 'set', value: lit('HTTPS://UP.TEST/Path'))],
      'urlTwo': [
        ov('url', 'set', value: lit('https://one.test/')),
        ov('url', 'set', value: lit('https://two.test/')),
      ],
      'urlUnresolved': [ov('url', 'set', value: tpl('{{nothere}}/x'))],
      'headerSet': [ov('header', 'set', key: 'X-New', value: lit('v'))],
      'headerReplaceCase': [ov('header', 'set', key: 'X-TRACE', value: lit('new'))],
      'headerRemove': [ov('header', 'remove', key: 'x-keep')],
      'headerRemoveMissing': [ov('header', 'remove', key: 'X-Nope')],
      'headerBadName': [ov('header', 'set', key: 'Bad Name', value: lit('v'))],
      'headerNoKey': [ov('header', 'set', value: lit('v'))],
      'headerNewline': [ov('header', 'set', key: 'X-A', value: lit('a\nb'))],
      'headerCr': [ov('header', 'set', key: 'X-A', value: lit('a\rb'))],
      'headerNotString': [ov('header', 'set', key: 'X-A', value: lit(5))],
      'headerFromRef': [ov('header', 'set', key: 'X-Id', value: tpl('id-{{steps["s2"].response.headers.x-id}}'))],
      'headerAuth': [ov('header', 'set', key: 'Authorization', value: tpl('Bearer {{token}}'))],
      'contentTypeSet': [ov('header', 'set', key: 'content-type', value: lit('text/csv'))],
      'contentTypeRemove': [ov('header', 'remove', key: 'Content-Type')],
      'querySetNew': [ov('query', 'set', key: 'n', value: lit('1'))],
      'querySetExisting': [ov('query', 'set', key: 'x', value: lit('9'))],
      'querySetList': [ov('query', 'set', key: 'x', value: lit(['a', 'b c']))],
      'querySetEmptyList': [ov('query', 'set', key: 'x', value: lit([]))],
      'queryRemove': [ov('query', 'remove', key: 'x')],
      'queryRemoveAll': [
        ov('query', 'remove', key: 'x'),
        ov('query', 'remove', key: 'y'),
        ov('query', 'remove', key: 'token'),
        ov('query', 'remove', key: 'a b'),
      ],
      'querySpecial': [ov('query', 'set', key: 'k&=?#', value: lit('v&=?# \u00e9 +'))],
      'queryEncodedName': [ov('query', 'set', key: 'a b', value: lit('z'))],
      'queryUnicodeKey': [ov('query', 'set', key: '\u00fc', value: lit('z'))],
      'queryEmptyKey': [ov('query', 'set', key: '', value: lit('z'))],
      'queryNoKey': [ov('query', 'set', value: lit('z'))],
      'queryNotString': [ov('query', 'set', key: 'x', value: lit(5))],
      'queryMixedList': [ov('query', 'set', key: 'x', value: lit(['a', 1]))],
      'queryFromRef': [ov('query', 'set', key: 'id', value: ref('s1', ['body', 'items', 1, 'id']))],
      'queryRefObject': [ov('query', 'set', key: 'id', value: ref('s1', ['body', 'nested']))],
      'queryTwice': [
        ov('query', 'set', key: 'x', value: lit('1')),
        ov('query', 'set', key: 'x', value: lit('2')),
      ],
      'bodySetObject': [ov('body', 'set', value: lit({'a': 1, 'b': [1.5, 2.0, null, true]}))],
      'bodySetRefs': [
        ov('body', 'set', value: {
          'id': ref('s1', ['body', 'items', 0, 'id']),
          'big': ref('s1', ['body', 'big']),
          'tiny': ref('s1', ['body', 'tiny']),
          'whole': ref('s1', ['body', 'whole']),
          'text': ref('s1', ['body', 'text']),
          'tpl': tpl('t-{{A}}'),
        }),
      ],
      'bodySetString': [ov('body', 'set', value: lit('hello'))],
      'bodySetNumber': [ov('body', 'set', value: lit(7))],
      'bodySetNull': [ov('body', 'set', value: lit(null))],
      'bodyRemove': [ov('body', 'remove')],
      'bodyThenHeader': [
        ov('body', 'set', value: lit('x')),
        ov('header', 'set', key: 'Content-Type', value: lit('text/x')),
      ],
      'unknownKind': [ov('cookie', 'set', key: 'a', value: lit('b'))],
      'unknownOp': [
        {
          'target': {'kind': 'query', 'key': 'a'},
          'operation': 'append',
          'value': lit('b'),
        },
      ],
      'noTarget': [
        {'operation': 'set', 'value': lit('b')},
      ],
      'targetNotMap': [
        {'target': 'query', 'operation': 'set', 'value': lit('b')},
      ],
      'setNoValue': [ov('query', 'set', key: 'a', hasValue: false)],
      'bindingFail': [ov('query', 'set', key: 'a', value: ref('s9', ['body']))],
      'bindingInvalid': [
        ov('query', 'set', key: 'a', value: {'kind': 'reference', 'source': 'x'}),
      ],
      'urlFirst': [
        ov('query', 'set', key: 'n', value: lit('1')),
        ov('url', 'set', value: lit('https://late.test/a?old=1')),
      ],
      'mixed': [
        ov('header', 'set', key: 'X-M', value: lit('m')),
        ov('query', 'set', key: 'x', value: lit('q')),
        ov('body', 'set', value: lit({'k': 'v'})),
      ],
    };

    final cases = <Map<String, Object?>>[];
    for (final d in drafts) {
      for (final entry in overrideSets.entries) {
        final draft = draftOf(d);
        Map<String, Object?> outcome;
        try {
          final r = preparer.prepare(
            draft: draft,
            overrides: entry.value,
            resolver: resolver,
          );
          outcome = switch (r) {
            Success(:final value) => {
              'ok': {
                'method': value.method,
                'url': value.url.toString(),
                'headers': [
                  for (final h in value.headers.entries) [h.key, h.value],
                ],
                'body': value.body,
                'multipart': value.multipartFields == null
                    ? null
                    : [
                        for (final h in value.multipartFields!.entries)
                          [h.key, h.value],
                      ],
              },
            },
            Err(:final failure) => {'message': failure.message},
          };
        } on Object catch (e) {
          outcome = {'crash': e.runtimeType.toString()};
        }
        cases.add({
          'draft': d,
          'overrides': entry.value,
          'overrideName': entry.key,
          ...outcome,
        });
      }
    }

    // Inherited-URL filter alone.
    final filterUrls = <String>[
      'https://a.test/p?x=1&y=2#f',
      'https://a.test/p?x=1&x=2&z=3',
      'https://a.test/p?x',
      'https://a.test/p?=v&x=1',
      'https://a.test/p?&&x=1&&',
      'https://a.test/p#f?x=1',
      'https://a.test/p',
      '{{baseUrl}}/p?x={{A}}&y=2',
      '{{baseUrl}}/p?x={{nope}}&y=2',
      'https://a.test/p?q={{a?b&c}}&x=1',
      'https://a.test/p?%78=1&y',
      'https://a.test/p?x+y=1&x=2',
      'https://a.test/p?%zz=1&x=2',
      'https://a.test/p?x=1#a#b',
      'https://a.test/\u00e9?x=\u00fc&y=2',
    ];
    const keySets = [
      ['x'],
      ['y'],
      ['x', 'y'],
      ['nope'],
      <String>[],
    ];
    final filters = <Map<String, Object?>>[];
    for (final url in filterUrls) {
      for (final keys in keySets) {
        final overrides = [
          for (final k in keys) ov('query', 'remove', key: k),
        ];
        Object? result;
        try {
          result = const PipelineInheritedUrl().filter(
            url,
            overrides,
            VariableResolver(environment),
          );
        } on Object catch (e) {
          result = {'crash': e.runtimeType.toString()};
        }
        filters.add({'url': url, 'keys': keys, 'result': result});
      }
    }

    final file = File('migration/fixtures/pipeline_7b_prepare.json');
    file.writeAsStringSync(jsonEncode({'prepare': cases, 'filter': filters}));
    expect(cases, isNotEmpty);
  });
}
