// Writes migration/fixtures/requests.json from the running Dart code. Run:
//   flutter test test/migration/slice5a_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/environments/services/variable_resolver.dart';
import 'package:api_caffeine/modules/requests/models/http_method.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/http_response_result.dart';
import 'package:api_caffeine/modules/requests/models/key_value.dart';
import 'package:api_caffeine/modules/requests/models/prepared_request.dart';
import 'package:api_caffeine/modules/requests/models/request_auth.dart';
import 'package:api_caffeine/modules/requests/models/request_body.dart';
import 'package:api_caffeine/modules/requests/repositories/http_request_repository.dart';
import 'package:api_caffeine/modules/requests/repositories/request_row_mapper.dart';
import 'package:api_caffeine/modules/requests/services/bulk_edit.dart';
import 'package:api_caffeine/modules/requests/services/missing_secret_check.dart';
import 'package:api_caffeine/modules/requests/services/request_builder.dart';
import 'package:api_caffeine/modules/requests/services/send_request_service.dart';
import 'package:api_caffeine/modules/requests/services/url_params_sync.dart';
import 'package:flutter_test/flutter_test.dart';

class _NoSend implements HttpRequestRepository {
  @override
  Future<Result<HttpResponseResult>> send(PreparedRequest r, CancelSignal s, {int? maxResponseBytes}) =>
      throw UnimplementedError();
}

KeyValue kv(Map<String, dynamic> j) => KeyValue(
  key: j['key'] as String? ?? '',
  value: j['value'] as String? ?? '',
  enabled: j['enabled'] as bool? ?? true,
);

Map<String, Object?> kvJson(KeyValue k) => {'key': k.key, 'value': k.value, 'enabled': k.enabled};

HttpRequestDraft draftFrom(Map<String, dynamic> j) {
  final a = j['auth'] as Map<String, dynamic>?;
  final b = j['body'] as Map<String, dynamic>?;
  return HttpRequestDraft(
    method: HttpMethod.values.firstWhere((m) => m.label == (j['method'] ?? 'GET')),
    url: j['url'] as String? ?? '',
    params: [for (final p in (j['params'] as List? ?? const [])) kv(p as Map<String, dynamic>)],
    headers: [for (final p in (j['headers'] as List? ?? const [])) kv(p as Map<String, dynamic>)],
    auth: a == null
        ? const RequestAuth.none()
        : switch (a['type']) {
            'bearer' => RequestAuth.bearer(token: a['token'] as String? ?? ''),
            'basic' => RequestAuth.basic(
              username: a['username'] as String? ?? '',
              password: a['password'] as String? ?? '',
            ),
            'apiKey' => RequestAuth.apiKey(
              name: a['name'] as String? ?? '',
              value: a['value'] as String? ?? '',
              location: a['location'] == 'query' ? ApiKeyLocation.query : ApiKeyLocation.header,
            ),
            _ => const RequestAuth.none(),
          },
    body: b == null
        ? const RequestBody()
        : RequestBody(
            type: switch (b['type']) {
              'json' => BodyType.json,
              'formData' => BodyType.formData,
              'urlEncoded' => BodyType.urlEncoded,
              'raw' => BodyType.raw,
              _ => BodyType.none,
            },
            text: b['text'] as String? ?? '',
            fields: [for (final p in (b['fields'] as List? ?? const [])) kv(p as Map<String, dynamic>)],
          ),
  );
}

void main() {
  test('write request fixtures', () {
    final urls = <String>[
      '', ' ', 'example.com', 'http://x', 'https://x:8080/p?q=1#f', 'ftp://x', 'http://', 'http://ht tp',
      'http://a b/', '//x', 'localhost:3000/api', 'HTTP://X', 'http://[::1]:80/', 'http://user:pw@h/',
      'http://h/a b', 'http://h/?q=a b&c=%zz', 'http://h:99999/', 'http://exa%20mple.com', 'http://ex ample',
      'http://h/日本', 'http://日本.jp/', '  http://h/p  ', 'http://h?x=1', 'http://h#frag', 'https://h/a%2Fb',
      'http://h/a//b/../c', 'http://H.Example.COM:80/P', 'mailto:a@b.c', 'http://h/?a=1&a=2', 'http://h/?q=ü',
      'http://h/ a', "http://h/'\"<>", 'http://-/', 'http://1.2.3.4/', 'http://h:/', 'http://h:abc/',
    ];
    final parse = [
      for (final u in urls)
        () {
          final uri = RequestBuilder.parseUrl(u);
          return {'input': u, 'url': uri?.toString(), 'host': uri?.host, 'port': uri?.hasPort == true ? uri?.port : null};
        }(),
    ];

    final env = {
      'base': 'http://h',
      'tok': 'T0K',
      'user': 'me',
      'pw': 'p:w',
      'k': 'x-key',
      'v': 'a b&c',
      'nest': '{{base}}/n',
    };
    final drafts = <Map<String, dynamic>>[
      {'url': 'example.com'},
      {'url': ' '},
      {'url': 'ftp://x'},
      {'url': '{{base}}/a?x={{tok}}'},
      {'url': '{{missing}}/a'},
      {'url': '{{a}}{{b}}/{{a}}'},
      {'url': '{{nest}}'},
      {'url': 'http://h', 'headers': [
        {'key': 'X-A', 'value': '1'},
        {'key': 'x-a', 'value': '2'},
        {'key': '', 'value': 'skip'},
        {'key': '  ', 'value': 'skip'},
        {'key': 'Off', 'value': 'no', 'enabled': false},
        {'key': 'X-{{k}}', 'value': '{{tok}}'},
      ]},
      {'url': 'http://h', 'headers': [{'key': 'authorization', 'value': 'mine'}], 'auth': {'type': 'bearer', 'token': '{{tok}}'}},
      {'url': 'http://h', 'auth': {'type': 'bearer', 'token': ''}},
      {'url': 'http://h', 'auth': {'type': 'basic', 'username': '{{user}}', 'password': '{{pw}}'}},
      {'url': 'http://h', 'auth': {'type': 'basic', 'username': 'é', 'password': '✓'}},
      {'url': 'http://h', 'auth': {'type': 'apiKey', 'name': '{{k}}', 'value': '{{tok}}', 'location': 'header'}},
      {'url': 'http://h', 'auth': {'type': 'apiKey', 'name': 'api_key', 'value': '{{v}}', 'location': 'query'}},
      {'url': 'http://h/p?a=1&a=2&b=x%20y&c', 'auth': {'type': 'apiKey', 'name': 'k', 'value': 'v', 'location': 'query'}},
      {'url': 'http://h/p?k=old&z=1', 'auth': {'type': 'apiKey', 'name': 'k', 'value': 'new', 'location': 'query'}},
      {'url': 'http://h/p?q=a+b&r=%E2%9C%93', 'auth': {'type': 'apiKey', 'name': 'k', 'value': 'ü', 'location': 'query'}},
      {'url': 'http://h/p#frag', 'auth': {'type': 'apiKey', 'name': 'k', 'value': 'v', 'location': 'query'}},
      {'url': 'http://h', 'auth': {'type': 'apiKey', 'name': '', 'value': 'v', 'location': 'query'}},
      {'url': 'http://h', 'auth': {'type': 'apiKey', 'name': '', 'value': 'v', 'location': 'header'}},
      {'method': 'POST', 'url': 'http://h', 'body': {'type': 'json', 'text': '{"a":"{{tok}}"}'}},
      {'method': 'POST', 'url': 'http://h', 'body': {'type': 'json', 'text': '  \n '}},
      {'method': 'POST', 'url': 'http://h', 'headers': [{'key': 'content-type', 'value': 'application/vnd.api+json'}], 'body': {'type': 'json', 'text': '{}'}},
      {'method': 'POST', 'url': 'http://h', 'body': {'type': 'raw', 'text': 'hello {{user}}'}},
      {'method': 'POST', 'url': 'http://h', 'body': {'type': 'raw', 'text': ''}},
      {'method': 'POST', 'url': 'http://h', 'body': {'type': 'urlEncoded', 'fields': [
        {'key': 'a b', 'value': 'c&d=e'},
        {'key': 'ü', 'value': '✓ ~-_.!*()\''},
        {'key': 'off', 'value': 'x', 'enabled': false},
        {'key': '', 'value': 'skip'},
        {'key': 'k', 'value': '{{v}}'},
      ]}},
      {'method': 'POST', 'url': 'http://h', 'body': {'type': 'urlEncoded', 'fields': []}},
      {'method': 'POST', 'url': 'http://h', 'headers': [{'key': 'Content-Type', 'value': 'x/y'}], 'body': {'type': 'urlEncoded', 'fields': [{'key': 'a', 'value': '1'}]}},
      {'method': 'POST', 'url': 'http://h', 'headers': [{'key': 'Content-Type', 'value': 'x/y'}, {'key': 'X', 'value': '1'}], 'body': {'type': 'formData', 'fields': [
        {'key': 'a', 'value': '1'}, {'key': 'a', 'value': '2'}, {'key': 'b', 'value': '{{tok}}'}, {'key': 'off', 'value': 'x', 'enabled': false},
      ]}},
      {'url': 'http://h/p?=c&&d=1=2&e=%zz', 'auth': {'type': 'apiKey', 'name': 'k', 'value': 'v', 'location': 'query'}},
      {'url': 'http://h/p?a=%E2%9C%93&b=%e2%9c%93&c=%ff', 'auth': {'type': 'apiKey', 'name': 'k', 'value': 'v', 'location': 'query'}},
      {'url': 'http://h/p?a=1', 'auth': {'type': 'apiKey', 'name': 'a b', 'value': '', 'location': 'query'}},
      {'method': 'DELETE', 'url': 'http://h', 'body': {'type': 'json', 'text': '{}'}},
      {'method': 'HEAD', 'url': 'http://h'},
      {'method': 'OPTIONS', 'url': 'http://h'},
    ];
    final builder = <Map<String, Object?>>[];
    for (final d in drafts) {
      final service = SendRequestService(_NoSend(), resolver: VariableResolver(env));
      Result<PreparedRequest> result;
      try {
        result = service.prepare(draftFrom(d));
      } on Object catch (e) {
        builder.add({'draft': d, 'ok': false, 'threw': e.runtimeType.toString(), 'failure': null, 'prepared': null});
        continue;
      }
      final p = result.valueOrNull;
      builder.add({
        'draft': d,
        'ok': p != null,
        'failure': result.failureOrNull?.message,
        'failureType': result.failureOrNull?.runtimeType.toString(),
        'prepared': p == null
            ? null
            : {
                'method': p.method,
                'url': p.url.toString(),
                'headers': [for (final e in p.headers.entries) [e.key, e.value]],
                'body': p.body,
                'multipart': p.multipartFields?.entries.map((e) => [e.key, e.value]).toList(),
              },
      });
    }

    // Query string handling in the multipart map: later duplicates replace earlier ones (a Dart map).
    final sync = <Map<String, Object?>>[];
    final syncUrls = ['http://h', 'http://h?', 'http://h?a=1&b=2', 'http://h?a&b=&=c&&d=1=2', 'http://h/p?x=1#frag', 'http://h#frag', '{{base}}/p?x={{v}}'];
    for (final u in syncUrls) {
      for (final existing in [
        <Map<String, dynamic>>[],
        [{'key': 'old', 'value': 'v', 'enabled': false}, {'key': 'live', 'value': 'v'}],
      ]) {
        final params = UrlParamsSync.paramsFromUrl(u, [for (final e in existing) kv(e)]);
        sync.add({
          'url': u,
          'existing': existing,
          'params': [for (final p in params) kvJson(p)],
        });
      }
    }
    final withParams = <Map<String, Object?>>[];
    for (final u in ['http://h', 'http://h?old=1', 'http://h/p?x=1#frag', 'http://h#frag', 'http://h?a=1#f?g']) {
      for (final params in [
        <Map<String, dynamic>>[],
        [{'key': 'a', 'value': '1'}],
        [{'key': 'a', 'value': ''}, {'key': 'b', 'value': 'x y'}, {'key': '', 'value': 'skip'}, {'key': 'off', 'value': '1', 'enabled': false}],
      ]) {
        withParams.add({'url': u, 'params': params, 'result': UrlParamsSync.urlWithParams(u, [for (final p in params) kv(p)])});
      }
    }

    final bulkTexts = ['', 'a: 1', 'a: 1\n# b: 2\n\n  c :  3  \nnocolon\n#\n# only\nk: v: w', '\r\na: 1\r\n', '#a:1'];
    final bulk = [
      for (final t in bulkTexts)
        {'text': t, 'items': [for (final i in parseBulk(t)) kvJson(i)]},
    ];
    final formatCases = [
      <Map<String, dynamic>>[],
      [{'key': 'a', 'value': '1'}, {'key': 'b', 'value': '2', 'enabled': false}, {'key': '', 'value': ''}, {'key': '', 'value': 'v'}],
    ];
    final format = [
      for (final f in formatCases) {'items': f, 'text': formatBulk([for (final i in f) kv(i)])},
    ];

    final missing = <Map<String, Object?>>[];
    final missingDrafts = <Map<String, dynamic>>[
      {'url': 'http://h/{{sec}}'},
      {'url': 'http://h', 'headers': [{'key': 'X', 'value': '{{sec}}'}]},
      {'url': 'http://h', 'headers': [{'key': 'X', 'value': '{{sec}}', 'enabled': false}]},
      {'url': 'http://h', 'auth': {'type': 'bearer', 'token': '{{sec}}'}},
      {'url': 'http://h', 'auth': {'type': 'basic', 'username': 'u', 'password': 'a{{other}}{{sec}}'}},
      {'url': 'http://h', 'body': {'type': 'json', 'text': '{"a":"{{sec}}"}'}},
      {'url': 'http://h', 'body': {'type': 'urlEncoded', 'fields': [{'key': '{{sec}}', 'value': '1'}]}},
      {'url': 'http://h', 'params': [{'key': 'q', 'value': '{{sec}}'}]},
      {'url': 'http://h'},
    ];
    for (final d in missingDrafts) {
      final f = missingSecretFailure(draftFrom(d), {'sec'});
      missing.add({'draft': d, 'failure': f?.message, 'noneMissing': missingSecretFailure(draftFrom(d), {}) == null});
    }

    // Rows: draft -> columns, and odd stored rows -> draft.
    final toRows = [
      for (final d in drafts.take(30).where((d) => d['body'] != null || d['auth'] != null || d['headers'] != null))
        {'draft': d, 'row': RequestRowMapper.toRow(draftFrom(d))},
    ];
    Map<String, Object?> rowIn(Map<String, Object?> extra) => {
      'id': 'r1', 'collection_id': 'c1', 'name': 'n', ...extra,
    };
    final oddRows = <Map<String, Object?>>[
      rowIn({}),
      rowIn({'method': 'TRACE', 'body_type': 'weird', 'body': 'x', 'position': 3, 'version': 7}),
      rowIn({'method': 'POST', 'body_type': 'json', 'body': '{"a":1}', 'url': 'http://h'}),
      rowIn({'body_type': 'urlEncoded', 'body': '[{"key":"a","value":"1"},{"key":"b"},{"value":"v","enabled":false},5,"x"]'}),
      rowIn({'body_type': 'formData', 'body': 'not json'}),
      rowIn({'body_type': 'formData', 'body': '{"a":1}'}),
      rowIn({'body_type': 'raw', 'body': null}),
      rowIn({'params': 'x', 'headers': [{'key': 'h', 'value': 'v', 'enabled': false}, 7]}),
      rowIn({'auth': {'type': 'apiKey', 'name': 'n', 'value': 'v', 'location': 'query'}}),
      rowIn({'auth': {'type': 'apiKey', 'name': 'n', 'value': 'v', 'location': 'cookie'}}),
      rowIn({'auth': {'type': 'bearer'}}),
      rowIn({'auth': {'type': 'basic', 'username': 'u'}}),
      rowIn({'auth': 'none'}),
      rowIn({'auth': {'type': 'oauth'}}),
      rowIn({'response_schema_enabled': true, 'response_schema_source': '{"type":"object"}'}),
    ];
    final fromRows = [
      for (final r in oddRows)
        () {
          final saved = RequestRowMapper.fromRow(r);
          final d = saved.draft;
          return {
            'row': r,
            'position': saved.position,
            'version': saved.version,
            'method': d.method.label,
            'url': d.url,
            'params': [for (final p in d.params) kvJson(p)],
            'headers': [for (final p in d.headers) kvJson(p)],
            'bodyType': d.body.type.name,
            'bodyText': d.body.text,
            'bodyFields': [for (final p in d.body.fields) kvJson(p)],
            'schemaEnabled': d.responseSchemaEnabled,
            'schemaSource': d.responseSchemaSource,
            'authRow': RequestRowMapper.toRow(d)['auth'],
          };
        }(),
    ];

    final out = {
      'rowsToRow': toRows,
      'rowsFromRow': fromRows,
      'env': env,
      'parseUrl': parse,
      'builder': builder,
      'paramsFromUrl': sync,
      'urlWithParams': withParams,
      'parseBulk': bulk,
      'formatBulk': format,
      'missingSecret': missing,
    };
    File('migration/fixtures/requests.json')
      ..createSync(recursive: true)
      ..writeAsStringSync(const JsonEncoder.withIndent('  ').convert(out));
  });
}
