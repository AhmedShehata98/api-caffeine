// Writes migration/fixtures/import.json from the running Dart code. Run:
//   flutter test test/migration/slice6_import_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/import/models/import_result.dart';
import 'package:api_caffeine/modules/import/services/curl_parser.dart';
import 'package:api_caffeine/modules/import/services/postman_importer.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/key_value.dart';
import 'package:api_caffeine/modules/requests/models/request_auth.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, Object?> kv(KeyValue k) => {
  'key': k.key,
  'value': k.value,
  'enabled': k.enabled,
};

Map<String, Object?> authJson(RequestAuth a) => a.when(
  none: () => {'type': 'none'},
  bearer: (t) => {'type': 'bearer', 'token': t},
  basic: (u, p) => {'type': 'basic', 'username': u, 'password': p},
  apiKey: (n, v, l) => {
    'type': 'apiKey',
    'name': n,
    'value': v,
    'location': l.name,
  },
);

Map<String, Object?> draftJson(HttpRequestDraft d) => {
  'method': d.method.label,
  'url': d.url,
  'params': [for (final p in d.params) kv(p)],
  'headers': [for (final p in d.headers) kv(p)],
  'auth': authJson(d.auth),
  'body': {
    'type': d.body.type.name,
    'text': d.body.text,
    'fields': [for (final f in d.body.fields) kv(f)],
  },
};

Map<String, Object?> resultJson(Result<ParsedImport> r) {
  final f = r.failureOrNull;
  if (f != null) return {'ok': false, 'failure': f.message};
  final v = r.valueOrNull!;
  return {
    'ok': true,
    'name': v.name,
    'requests': [
      for (final q in v.requests)
        {'name': q.name, 'draft': draftJson(q.draft)},
    ],
    'skipped': v.skipped,
  };
}

const schema21 =
    'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';

String collection(
  Object? items, {
  Object? name = 'C',
  Object? auth,
  Object? schema = schema21,
  Map<String, Object?> extra = const {},
}) => jsonEncode({
  'info': {'name': name, 'schema': schema},
  if (auth != null) 'auth': auth,
  'item': items,
  ...extra,
});

Map<String, Object?> item(
  String name,
  Object? request, {
  Object? auth,
  Object? event,
  Object? sub,
}) => {
  'name': name,
  if (request != null) 'request': request,
  if (auth != null) 'auth': auth,
  if (event != null) 'event': event,
  if (sub != null) 'item': sub,
};

Map<String, Object?> get(Object? url, [Map<String, Object?> more = const {}]) =>
    {'method': 'GET', 'url': url, ...more};

Map<String, Object?> post(Object body, [Object? headers]) => {
  'method': 'POST',
  'url': 'u',
  'body': body,
  if (headers != null) 'header': headers,
};

Map<String, Object?> bearerAuth(Object? token) => {
  'type': 'bearer',
  'bearer': [
    {'key': 'token', 'value': token},
  ],
};

const curls = <String>[
  'curl https://api.test/users',
  'curl -X PUT https://a.test',
  'curl -XDELETE https://a.test',
  'curl --request=PATCH https://a.test',
  'curl -I https://a.test',
  'curl -I -X POST https://a.test',
  'curl -X POST -X GET https://a.test',
  'curl -X TRACE https://a.test',
  'curl -x GET https://a.test',
  "curl https://a.test -H 'Accept: text/plain' -H 'X-Id:  7 ' -H 'oops' -H ':x' -H 'a:'",
  'curl https://a.test/u -H "Content-Type: application/json" -d \'{"name":"Rex"}\'',
  'curl https://a.test/u -H "Content-Type: Application/JSON" -d \'{"name":"Rex"}\'',
  'curl https://a.test/u -H "Content-Type: application/json; charset=utf-8" -d \'{"name":"Rex"}\'',
  'curl https://a.test/u -H "content-type: application/vnd.api+json" -d \'{}\'',
  "curl https://a.test --data-raw '[1,2]'",
  "curl https://a.test -d '  {\"a\":1}'",
  "curl https://a.test -d 'a=1&b=hello%20world' -d 'c=3'",
  "curl https://a.test -d 'a=1+2&b=%E3%81%82&c=%FF&d=%zz&e'",
  "curl https://a.test -d 'a=1&&b=2&'",
  "curl https://a.test -d 'a=b=c'",
  "curl https://a.test -d 'a=b c'",
  "curl https://a.test -d 'name'",
  "curl https://a.test -d 'k=v\u00a0w'",
  "curl https://a.test -d 'k=v\u0085w'",
  "curl https://a.test -d 'k=v\ufeffw'",
  "curl https://a.test -H 'Content-Type: application/x-www-form-urlencoded' -d 'plain text'",
  "curl https://a.test -H 'Content-Type: text/plain' -d 'hello there'",
  "curl https://a.test -H 'Content-Type: text/xml' -d '<a/>'",
  'curl https://a.test -d hello',
  "curl https://a.test -d ''",
  "curl https://a.test -d '' -d 'x=1'",
  'curl https://a.test -d @body.json',
  'curl https://a.test --data-binary @- ',
  "curl https://a.test --data-urlencode 'q=a b'",
  "curl https://a.test --data-ascii 'x=1'",
  'curl -u rex:pa:ss https://a.test',
  'curl -u rex https://a.test',
  'curl --user=rex:pw https://a.test',
  'curl -urex:pw https://a.test',
  "curl https://a.test -H 'Authorization: Bearer abc'",
  "curl https://a.test -H 'authorization:   bearer   abc  '",
  "curl https://a.test -H 'Authorization: Bearer'",
  "curl https://a.test -H 'Authorization: Bearer '",
  "curl https://a.test -H 'Authorization: Basic xyz'",
  "curl https://a.test -u a:b -H 'Authorization: Bearer abc'",
  "curl https://a.test -F 'title=cat' -F 'photo=@cat.png'",
  "curl https://a.test -F 'title' -F 'x=a=b'",
  "curl https://a.test -F 'a=1' -d 'b=2'",
  "curl https://a.test -X PUT -F 'a=1'",
  'curl -G https://a.test/s -d q=dart -d page=2',
  'curl -G https://a.test/s?x=1 -d q=dart',
  'curl -G https://a.test/s',
  'curl --get https://a.test/s -X POST -d q=1',
  'curl -G -I https://a.test/s',
  'curl "https://a.test/x" \\\n  -H "X-A: say \\"hi\\"" \\\n  --data-raw \$\'{"t":"a\\nb"}\'',
  'curl "https://a.test/x" \\\r\n  -H "X-A: 1"',
  "curl https://a.test -H \$'X-T: a\\tb\\rc\\\\d\\'e\\\"f\\qg'",
  "curl https://a.test -d \$'caf\\u00e9 \\u0041 \\u41 \\uZZZZ \\u+041 \\u0x41 \\u00e'",
  "curl https://a.test -d \$'\\u-041'",
  "curl https://a.test -d \$'\\u{1F600}'",
  "curl https://a.test -d \$'trailing \\",
  "curl -sSL --compressed --url https://a.test -b 'k=v' -A 'tp/1' --max-time 5",
  'curl -sSL https://a.test',
  'curl -sX POST https://a.test',
  'curl -Ls https://a.test',
  'curl -vk https://a.test',
  'curl -sSLk https://a.test',
  'curl -Gs https://a.test -d a=1',
  'curl -kI https://a.test',
  'curl -qs https://a.test',
  'curl -Z https://a.test',
  'curl --foo https://a.test',
  'curl --foo=bar https://a.test',
  'curl -o out.txt https://a.test',
  'curl -oout.txt https://a.test',
  'curl --output=out.txt https://a.test',
  'curl -m5 https://a.test',
  'curl --retry 3 -e ref https://a.test',
  'curl https://a.test -o',
  'curl https://a.test -H',
  'curl -X POST',
  'curl',
  'curl ',
  'curl -',
  'curl - https://a.test',
  'curl https://a.test https://b.test',
  'curl --url https://a.test https://b.test',
  'curl https://a.test --url https://b.test',
  'curl --url= ',
  'curl --url=',
  'curl "" ',
  "curl ''",
  'curl https://a.test/users?x=1 -X POST',
  'curl -X POST https://a.test/users?x=1',
  'curl -X POST https://a.test',
  'curl -X POST https://a.test/',
  'curl -X POST a.test/path',
  'curl localhost:3000/api',
  'curl -X POST http://日本.jp/p',
  'curl http://h:99999/p',
  'curl http://h:abc/p',
  'curl "http://h/a b"',
  'curl http://h/a%2Fb',
  'curl http://h/a/../b',
  'curl http://h/./a//b',
  'curl http://H.EXAMPLE.com/P',
  'curl http://h/%e3%81%82',
  'curl http://h/ü',
  'curl http://h/#frag',
  'curl http://h?x=1',
  'curl http://h#f',
  'curl http://user:pw@h/p',
  'curl http://[::1]:80/p',
  'curl http://[::1]/',
  'curl ftp://h/p',
  'curl mailto:a@b.c',
  'curl //h/p',
  'curl /just/a/path',
  'curl {{baseUrl}}/u',
  "curl '{{baseUrl}}/u' -H 'X-T: {{token}}'",
  "curl 'http://{{host}}:{{port}}/u'",
  'curl http://exa%20mple.com/p',
  'curl http://-/',
  'curl http://1.2.3.4/p',
  "curl 'oops",
  'curl "oops',
  "curl \$'oops",
  'wget https://a.test',
  'CURL https://a.test',
  'curl\thttps://a.test',
  'curl\n https://a.test',
  '  curl https://a.test  ',
  '\ufeffcurl https://a.test',
  '',
  '   ',
  "curl 'https://a.test'\"/x\"y",
  'curl https://a.test/a\\ b',
  'curl https://a.test/\\"q\\"',
  'curl "https://a.test/\\n\\\$x\\`y\\\\z"',
  "curl https://a.test -H 'A: b' -H 'a: c'",
  "curl https://a.test -b 'a=1' -H 'Cookie: b=2'",
  "curl https://a.test -H 'X: 1' -H 'Content-Type: application/json' -d '{}'",
  "curl https://a.test -H 'Content-Type: application/json' -d 'not json'",
  "curl https://a.test -H 'Content-Type: application/json' -d 'a=1'",
  "curl https://a.test -X GET -d '{\"a\":1}'",
  "curl https://a.test -X HEAD -d 'a=1'",
  "curl -d 'a=1' https://a.test -I",
  "curl https://a.test -d '[1' -d ']'",
  "curl https://a.test -d 'a=1' -d '{}'",
];

List<String> postmanSources() {
  final a = get('u');
  final f = <String>[
    File('test/fixtures/postman_sample_v21.json').readAsStringSync(),
    collection([]),
    collection([], name: ''),
    collection([], name: '   '),
    collection([], name: null),
    collection([], name: 5),
    collection([], name: true),
    collection([], name: 1.0),
    collection([], name: [1, 'a', null]),
    collection([], name: {
      'a': 1,
      'b': [true],
    }),
    collection([], name: 'x' * 300),
    collection([], name: '  padded  '),
    collection([], name: 'ü日本😀'),
    collection([item('A', get('https://a.test'))]),
    collection([item('A', {'method': 'get', 'url': 'https://a.test'})]),
    collection([item('A', {'method': 'Post', 'url': 'https://a.test'})]),
    collection([item('A', {'method': 'TRACE', 'url': 'https://a.test'})]),
    collection([
      item('A', {'url': 'https://a.test'}),
    ]),
    collection([
      item('A', {'method': null, 'url': 'https://a.test'}),
    ]),
    collection([
      item('A', {'method': 5, 'url': 'https://a.test'}),
    ]),
    collection([item('A', 'https://a.test')]),
    collection([item('A', null)]),
    collection([
      item('A', {'method': 'GET'}),
    ]),
    collection([item('A', get(null))]),
    collection([item('A', get(5))]),
    collection([item('A', get({}))]),
    collection([item('A', get({'raw': ''}))]),
    collection([item('A', get({'raw': 5}))]),
    collection([
      item(
        'A',
        get({
          'host': ['api', 'test'],
          'path': ['v1', 'u'],
          'protocol': 'https',
          'port': '8080',
        }),
      ),
    ]),
    collection([
      item('A', get({'host': 'api.test', 'path': 'v1/u'})),
    ]),
    collection([
      item('A', get({'host': 'api.test', 'port': 8080})),
    ]),
    collection([
      item(
        'A',
        get({
          'host': ['{{base}}'],
          'path': [
            {'type': 'x', 'value': 'v'},
            'a',
            1,
            null,
          ],
        }),
      ),
    ]),
    collection([
      item(
        'A',
        get({
          'host': ['a'],
          'path': [],
          'protocol': 'http',
          'query': [
            {'key': 'a', 'value': '1'},
            {'key': 'b', 'value': '', 'disabled': true},
            {'key': 'c'},
            {'key': null, 'value': null},
            5,
            'x',
          ],
        }),
      ),
    ]),
    collection([
      item(
        'A',
        get({
          'raw': 'https://a.test/p?a=1&b=2',
          'query': [
            {'key': 'a', 'value': '1'},
            {'key': 'b', 'value': '2', 'disabled': true},
            {'key': 'z', 'value': 'q', 'disabled': false},
          ],
        }),
      ),
    ]),
    collection([
      item('A', get({'raw': 'https://a.test', 'query': 'nope'})),
    ]),
    collection([
      item(
        'A',
        get('u', {
          'header': [
            {'key': 'A', 'value': 'b'},
            {'key': 'C', 'value': 5},
            {'key': 'D', 'value': null, 'disabled': true},
            {'value': 'nokey'},
            7,
            null,
            {'key': 'E', 'value': 'x', 'disabled': 'yes'},
          ],
        }),
      ),
    ]),
    collection([
      item('A', get('u', {'header': 'x'})),
    ]),
    collection([
      item(
        'A',
        get('u', {
          'header': {'a': 'b'},
        }),
      ),
    ]),
    // bodies
    collection([
      item('A', post({'mode': 'raw', 'raw': '{"a":1}'})),
    ]),
    collection([
      item(
        'A',
        post({
          'mode': 'raw',
          'raw': 'text',
          'options': {
            'raw': {'language': 'json'},
          },
        }),
      ),
    ]),
    collection([
      item(
        'A',
        post({
          'mode': 'raw',
          'raw': 'text',
          'options': {
            'raw': {'language': 'text'},
          },
        }),
      ),
    ]),
    collection([
      item(
        'A',
        post(
          {'mode': 'raw', 'raw': 'x'},
          [
            {'key': 'Content-Type', 'value': 'Application/JSON'},
          ],
        ),
      ),
    ]),
    collection([
      item(
        'A',
        post(
          {'mode': 'raw', 'raw': 'x'},
          [
            {'key': 'content-type', 'value': 'text/plain'},
            {'key': 'Content-Type', 'value': 'application/json'},
          ],
        ),
      ),
    ]),
    collection([
      item('A', post({'mode': 'raw'})),
    ]),
    collection([
      item('A', post({'mode': 'raw', 'raw': 5})),
    ]),
    collection([
      item('A', post({'mode': 'raw', 'raw': 'x', 'options': 'bad'})),
    ]),
    collection([
      item(
        'A',
        post({
          'mode': 'raw',
          'raw': 'x',
          'options': {'raw': 'bad'},
        }),
      ),
    ]),
    collection([
      item(
        'A',
        post({
          'mode': 'urlencoded',
          'urlencoded': [
            {'key': 'a', 'value': '1'},
            {'key': 'b', 'value': '2', 'disabled': true},
          ],
        }),
      ),
    ]),
    collection([
      item('A', post({'mode': 'urlencoded'})),
    ]),
    collection([
      item(
        'A',
        post({
          'mode': 'formdata',
          'formdata': [
            {'key': 'a', 'value': '1', 'type': 'text'},
            {'key': 'f', 'type': 'file', 'src': 'x'},
            {'type': 'file'},
            {'key': 'b', 'value': 'v', 'disabled': true},
            5,
            {'value': 'nokey'},
          ],
        }),
      ),
    ]),
    collection([
      item('A', post({'mode': 'formdata'})),
    ]),
    collection([
      item('A', post({'mode': 'formdata', 'formdata': 'x'})),
    ]),
    collection([
      item('A', post({'mode': 'graphql', 'graphql': {}})),
    ]),
    collection([
      item('A', post({'mode': 'file'})),
    ]),
    collection([
      item('A', post({'mode': 5})),
    ]),
    collection([
      item('A', post({'mode': 'none', 'raw': 'x'})),
    ]),
    collection([item('A', post({}))]),
    collection([item('A', post('x'))]),
    collection([
      item('A', {'method': 'POST', 'url': 'u', 'body': null}),
    ]),
    // auth
    collection([item('A', a)], auth: bearerAuth('T')),
    collection(
      [item('A', a)],
      auth: {
        'type': 'bearer',
        'bearer': {'token': 'T'},
      },
    ),
    collection([item('A', a)], auth: {'type': 'bearer'}),
    collection(
      [item('A', a)],
      auth: {
        'type': 'bearer',
        'bearer': [
          {'key': 'token', 'value': 5},
          {'key': 'token', 'value': 'second'},
        ],
      },
    ),
    collection(
      [item('A', a)],
      auth: {
        'type': 'basic',
        'basic': [
          {'key': 'username', 'value': 'u'},
          {'key': 'password', 'value': 'p'},
        ],
      },
    ),
    collection(
      [item('A', a)],
      auth: {
        'type': 'basic',
        'basic': [
          {'key': 'username', 'value': 'u'},
        ],
      },
    ),
    collection(
      [item('A', a)],
      auth: {
        'type': 'apikey',
        'apikey': [
          {'key': 'key', 'value': 'k'},
          {'key': 'value', 'value': 'v'},
        ],
      },
    ),
    collection(
      [item('A', a)],
      auth: {
        'type': 'apikey',
        'apikey': [
          {'key': 'key', 'value': 'k'},
          {'key': 'value', 'value': 'v'},
          {'key': 'in', 'value': 'query'},
        ],
      },
    ),
    collection(
      [item('A', a)],
      auth: {
        'type': 'apikey',
        'apikey': [
          {'key': 'in', 'value': 'header'},
          {'key': 'in', 'value': 'Query'},
        ],
      },
    ),
    collection([item('A', a)], auth: {'type': 'noauth'}),
    collection([item('A', a)], auth: {'type': 'oauth2', 'oauth2': []}),
    collection([item('A', a)], auth: {'type': 'digest'}),
    collection([item('A', a)], auth: {'type': null}),
    collection([item('A', a)], auth: {}),
    collection([item('A', a)], auth: 'bearer'),
    collection([
      item('A', get('u', {'auth': {'type': 'oauth1'}})),
    ]),
    collection(
      [
        item(
          'A',
          get('u', {
            'auth': {
              'type': 'basic',
              'basic': [
                {'key': 'username', 'value': 'r'},
              ],
            },
          }),
        ),
      ],
      auth: bearerAuth('T'),
    ),
    collection(
      [
        item(
          'A',
          get('u', {
            'auth': {'type': 'noauth'},
          }),
        ),
      ],
      auth: bearerAuth('T'),
    ),
    collection(
      [
        item(
          'F',
          null,
          sub: [item('B', a)],
          auth: {'type': 'basic', 'basic': []},
        ),
      ],
      auth: bearerAuth('T'),
    ),
    collection([
      item(
        'F',
        null,
        sub: [
          item('G', null, sub: [item('B', a)], auth: {'type': 'oauth2'}),
        ],
        auth: {'type': 'basic', 'basic': []},
      ),
    ]),
    collection(
      [
        item('F', null, sub: [item('B', a)], auth: {'type': 'oauth2'}),
      ],
      auth: bearerAuth('T'),
    ),
    collection([
      item(
        '',
        null,
        sub: [
          item('B', get('u', {'auth': {'type': 'oauth2'}})),
        ],
        auth: {'type': 'oauth2'},
      ),
    ]),
    // structure and names
    collection([
      item(
        'F',
        null,
        sub: [
          item('G', null, sub: [item('R', a)]),
        ],
      ),
    ]),
    collection([
      item('F', null, sub: [item('', a)]),
    ]),
    collection([item('', a)]),
    collection([item('  ', a)]),
    collection([item(' Pad ', a)]),
    collection([
      {'request': a},
    ]),
    collection([
      {'name': 5, 'request': a},
    ]),
    collection([
      {'name': null, 'request': a},
    ]),
    collection([
      {
        'name': [1, 2],
        'request': a,
      },
    ]),
    collection([
      item('x' * 200, null, sub: [item('y' * 200, a)]),
    ]),
    collection([item('F', null, sub: 'nope')]),
    collection([item('F', null, sub: [])]),
    collection([
      item('F', a, sub: [item('G', post({'mode': 'none'}))]),
    ]),
    collection([
      5,
      'x',
      null,
      [1],
      item('A', a),
    ]),
    collection([item('A', a, event: [])]),
    collection([
      item('A', a, event: [
        {'listen': 'test'},
      ]),
    ]),
    collection([item('A', a, event: 'x')]),
    collection([
      item(
        'F',
        null,
        sub: [item('A', a)],
        event: [
          {'listen': 'prerequest'},
        ],
      ),
    ]),
    collection([
      item('', a, event: [
        {'listen': 'test'},
      ]),
    ]),
    collection(
      [item('A', a)],
      extra: {
        'event': [
          {'listen': 'test'},
        ],
      },
    ),
    collection([
      item('A', a),
      item('A', get('v')),
    ]),
    // failures
    collection(
      [],
      schema:
          'https://schema.getpostman.com/json/collection/v2.0.0/collection.json',
    ),
    collection([], schema: 'collection/v2.1'),
    collection([], schema: 'x/collection/v2.1.5/y'),
    collection([], schema: 5),
    collection([], schema: ''),
    collection([], schema: null),
    jsonEncode({
      'info': {'name': 'x'},
      'item': [],
    }),
    jsonEncode({'info': 'x', 'item': []}),
    jsonEncode({
      'info': {'name': 'x', 'schema': schema21},
    }),
    jsonEncode({
      'info': {'name': 'x', 'schema': schema21},
      'item': {},
    }),
    jsonEncode({'hello': 1}),
    '[1,2]',
    '"x"',
    '5',
    'null',
    'true',
    'not json',
    '',
    ' ',
    '{',
    '{"a":1,}',
    '\ufeff{"info":{"name":"x","schema":"$schema21"},"item":[]}',
    ' \n{"info":{"name":"x","schema":"$schema21"},"item":[]}\n ',
    '{"info":{"name":"x","schema":"$schema21"},"item":[],"item":[{"name":"A","request":{"method":"GET","url":"u"}}]}',
    '{"info":{"name":"a","name":"b","schema":"$schema21"},"item":[]}',
    '{"info":{"name":"x","schema":"$schema21"},"item":[{"name":"N\\ud83d\\ude00\\u00e9","request":{"method":"GET","url":"u"}}]}',
    '{"info":{"name":1e3,"schema":"$schema21"},"item":[]}',
    '{"info":{"name":1e21,"schema":"$schema21"},"item":[]}',
    '{"info":{"name":-0,"schema":"$schema21"},"item":[]}',
    '{"info":{"name":12345678901234567890,"schema":"$schema21"},"item":[]}',
    '{"info":{"name":1.5e-7,"schema":"$schema21"},"item":[]}',
    '{"info":{"name":{"a":{"b":[1,2.5,"x",null,true]}},"schema":"$schema21"},"item":[]}',
  ];
  return f;
}

/// Copy of `_CurlState._nameFor` (private in the app): the part that depends on `Uri`.
String nameFor(String url) {
  final withScheme = url.contains('://') ? url : 'http://$url';
  final uri = Uri.tryParse(withScheme);
  final path = uri == null || uri.path.isEmpty || uri.path == '/'
      ? (uri?.host ?? url)
      : uri.path;
  return 'GET $path';
}

List<String> nameUrls() {
  final out = <String>[
    '',
    'h',
    'h/',
    'h/a/b',
    'h:80',
    'h:80/p',
    'h:/p',
    'h:abc/p',
    'h:8a/p',
    'h:99999/p',
    'http://h:-1/p',
    'http://h:+1/p',
    'http://h:-/p',
    'http://h:--1/p',
    'http://h:1-/p',
    'http://h: 1/p',
    'http://h:0x10/p',
    'http://h:0xg/p',
    'http://h:\uff11/p',
    'http://h:%31/p',
    'http://h:1.5/p',
    'http://[::A]/p',
    'http://[::A]',
    'http://[FE80::1]',
    'http://h\\a/b',
    'ftp://h/a\\b',
    'a\\b://h/x',
    'http://h/a\\\\b',
    'http://h/x?y\\z',
    'http://h/x#y\\z',
    'h:99999999999999999999999/p',
    'h:-1/p',
    'h:+1/p',
    ':80/p',
    ':foo',
    'a:b/c',
    'a:b',
    'x-y.z+w://h/p',
    '1x://h/p',
    '://h/p',
    'http:/h/p',
    'http:h/p',
    'http:///p',
    'http:////p',
    'http://:80/p',
    'http://@h/p',
    'http://u@h/p',
    'http://u:p@h/p',
    'http://u@v@h/p',
    'http://u:p:q@h:81/p',
    'http://h:81:82/p',
    'http://[::1]/p',
    'http://[::1]:80/p',
    'http://[::1]',
    'http://[::1',
    'http://::1]/p',
    'http://[]/p',
    'http://[1:2:3:4:5:6:7:8]/p',
    'http://[1:2:3:4:5:6:7:8:9]/p',
    'http://[::ffff:1.2.3.4]/p',
    'http://[fe80::1%25eth0]/p',
    'http://[v1.x]/p',
    'http://[::g]/p',
    'http://[::1]x/p',
    'http://[::1]:x/p',
    'http://H.Ex%41mple.COM/P%41th',
    'http://h/%41%7e%2d%2f%2F%3a%zz%4/%',
    'http://h/%e3%81%82/%E3%81',
    'http://h/a b/c d',
    'http://h/a\\b',
    'http://h/a|b^c`d{e}f<g>h"i',
    'http://h/[x]',
    'http://h/\u00fc/\u65e5\u672c/\u{1F600}',
    'http://h/a;b=c,d\$e&f+g!h*i(j)k\'l:m@n',
    'http://h/./a/../b/./c/..',
    'http://h/..',
    'http://h/../..',
    'http://h/a/..',
    'http://h/a/../..',
    'http://h/.',
    'http://h//..//x',
    'http://h/a/./',
    'http://h/a/.b/..c/...',
    'http://h?q',
    'http://h?q=/a/b',
    'http://h#f/a',
    'http://h/p?q#f',
    'http://h/p#f?q',
    'http://h/p?',
    'http://h/p#',
    'http://\u65e5\u672c.jp/p',
    'http://\u65e5\u672c.jp',
    'http://h\u00e9/p',
    'http://H\u00c9/',
    'http://h%C3%A9/',
    'http://h%c3%a9',
    'http://h%41',
    'http://h%2',
    'http://h%zz',
    'http://h%',
    'http://h%20x',
    'http://h x/p',
    'http://h\tx/p',
    'http://h\nx/p',
    'http://-/',
    'http://_/',
    'http://1.2.3.4',
    'http://1.2.3.4:5',
    'http://0x7f.1',
    'http://a..b/',
    'http://.a/',
    'http://a./',
    'http://localhost',
    'http://LOCALHOST/',
    'HTTP://H/P',
    'ftp://h/p',
    'file:///a/b',
    'file://h/a',
    'file:///',
    'file:',
    'file:a',
    'mailto:a@b.c',
    'urn:isbn:123',
    'tel:+1',
    'data:text/plain,hi',
    'javascript:alert(1)',
    '//h/p',
    '///p',
    '/p',
    '/',
    './p',
    '../p',
    'a/../b',
    'a/./b/',
    '.',
    '..',
    '?x',
    '#f',
    '{{base}}/u',
    '{{base}}://u',
    'http://{{host}}/u',
    'http://{{host}}:{{port}}/u',
    'http://h:{{port}}/u',
    'http://h/{{p}}/{{q}}',
    'http://h/\${a}',
    'http://h/u?x={{y}}',
    '{{a}}{{b}}',
    'a.test/x?u=http://y',
    'a.test/x#http://y',
    'a:b/x?u=http://y',
    '/x?u=http://y',
    'x y?u=http://y/z w',
    ' http://h/p',
    'http://h/p ',
    'http://h/p%20',
    'http://h/%',
    'http://h/%%',
    'http://h/%2',
    'http://h/%G0',
    'http://h/\ud83d\ude00',
  ];
  // Every printable ASCII character in the places a URL has structure.
  for (var c = 0x20; c < 0x7f; c++) {
    final ch = String.fromCharCode(c);
    out.addAll([
      'http://h/a${ch}b',
      'http://h${ch}x/p',
      'http://u$ch@h/p',
      'http://h:8$ch/p',
      'http://h/p?$ch',
      'a${ch}b',
      '${ch}a/b',
    ]);
  }
  return out;
}

void main() {
  test('write import fixtures', () async {
    final curl = <Map<String, Object?>>[];
    for (final c in curls) {
      try {
        curl.add({'input': c, ...resultJson(const CurlParser().parse(c))});
      } on Object catch (e) {
        curl.add({'input': c, 'crash': e.runtimeType.toString()});
      }
    }
    final postman = <Map<String, Object?>>[];
    for (final p in postmanSources()) {
      try {
        postman.add({
          'input': p,
          ...resultJson(await const PostmanImporter().parse(p)),
        });
      } on Object catch (e) {
        postman.add({'input': p, 'crash': e.runtimeType.toString()});
      }
    }
    final names = [
      for (final u in nameUrls()) {'url': u, 'name': nameFor(u)},
    ];
    File('migration/fixtures/import.json').writeAsStringSync(
      const JsonEncoder.withIndent(
        ' ',
      ).convert({'curl': curl, 'postman': postman, 'names': names}),
    );
    final crashes = [
      ...curl,
      ...postman,
    ].where((c) => c.containsKey('crash')).length;
    // ignore: avoid_print
    print('curl ${curl.length} postman ${postman.length} crashes $crashes');
  });
}
