// Writes migration/fixtures/pipeline_7b_checks.json from the running Dart code. Run:
//   flutter test test/migration/slice7b_checks_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_input_sensitivity.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_secret_keys.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:flutter_test/flutter_test.dart';

Object? guard(Object? Function() body) {
  try {
    return body();
  } on FormatException catch (e) {
    return {'format': e.message};
  } on Object catch (e) {
    return {'crash': e.runtimeType.toString()};
  }
}

HttpRequestDraft draftOf(Map<String, Object?> j) {
  KeyValue kv(Object? p) {
    final m = p! as Map<String, Object?>;
    return KeyValue(
      key: m['key']! as String,
      value: m['value']! as String,
      enabled: m['enabled'] as bool? ?? true,
    );
  }

  final auth = j['auth'] as Map<String, Object?>?;
  final body = j['body'] as Map<String, Object?>?;
  return HttpRequestDraft(
    url: j['url']! as String,
    headers: [for (final p in (j['headers'] as List? ?? [])) kv(p)],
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
            fields: [for (final f in (body['fields'] as List? ?? [])) kv(f)],
          ),
  );
}

Map<String, Object?> header(String k, String v, [bool enabled = true]) => {
  'key': k,
  'value': v,
  'enabled': enabled,
};

Map<String, Object?> ov(String kind, {String? key, Object? value, String op = 'set', String? format}) => {
  'target': {'kind': kind, if (key != null) 'key': key},
  'operation': op,
  if (op == 'set') 'value': value,
  if (format != null) 'bodyFormat': format,
};
Map<String, Object?> lit(Object? v) => {'kind': 'literal', 'value': v};
Map<String, Object?> tpl(String t) => {'kind': 'template', 'text': t};

void main() {
  test('write pipeline 7b check fixtures', () {
    final out = <String, Object?>{};

    // ---- redactor ----
    final bodies = <String>[
      '{"user":"ada","password":"hunter2","note":"pw is hunter2"}',
      '{"access_token":"abc123","nested":{"Api-Key":["k1","k2"],"echo":"abc123 k2"}}',
      '{"a":{"b":[{"c":"deep"},{"c":5}]},"copy":"deep","num":5,"flag":true,"none":null}',
      '{"s3cr3t":"x","key with s3cr3t":"y","v":"a b&c=d*e!(f)~\'g"}',
      '{"enc":"a%20b%26c%3Dd","form":"a+b%26c%3Dd"}',
      '[1,2.5,3.0,1e21,"s3cr3t"]',
      '"just s3cr3t text"',
      'plain text with s3cr3t and hunter2 and a b&c=d and a%20b',
      '{"id":12345,"other":"12345 and 1.5","f":1.5}',
      '{"caf\u00e9":"\u00fc\u00fc\u00fc\u00fc","e":"\u{1F600}\u{1F600}"}',
      '',
      '{bad json',
      '\ufeff{"a":1}',
      '{"Set-Cookie":"sid=9","authorization":{"x":[null,"z9"]},"echo":"z9 sid=9"}',
      '{"a":"short","b":"shorter short","c":"sho"}',
    ];
    final secretSets = <List<String>>[
      [],
      ['s3cr3t'],
      ['a b&c=d'],
      ['*e!(f)~\'g'],
      ['short', 'sho', 'shorter'],
      ['12345', '', '5'],
      ['hunter2', 'abc123'],
    ];
    final pathSets = <List<List<Object>>>[
      [],
      [
        ['body', 'a', 'b', 0],
      ],
      [
        ['body'],
      ],
      [
        ['body', 'user'],
        ['body', 'num'],
      ],
      [
        ['text'],
      ],
      [
        ['headers', 'X-Token'],
      ],
      [
        ['headers', 'x-multi', 1],
      ],
      [
        ['status'],
      ],
    ];
    final headerSets = <Map<String, List<String>>>[
      {},
      {
        'content-type': ['application/json'],
        'set-cookie': ['sid=9', 'z9'],
      },
      {
        'x-token': ['deep'],
        'X-Multi': ['one', 'ada'],
        'x-echo': ['s3cr3t', 'a+b%26c%3Dd'],
      },
    ];
    final redactions = <Map<String, Object?>>[];
    void redaction(String body, List<String> secrets, List<List<Object>> paths,
        Map<String, List<String>> headers,
        {bool sensitive = false, bool valid = true, int max = 4096}) {
      final r = const PipelineResponseRedactor().redact(
        body: body,
        validUtf8: valid,
        sensitive: sensitive,
        sensitivePaths: paths,
        secretValues: secrets.toSet(),
        maxBytes: max,
        headers: headers,
      );
      redactions.add({
        'body': body,
        'secrets': secrets,
        'paths': paths,
        'headers': [for (final e in headers.entries) [e.key, e.value]],
        'sensitive': sensitive,
        'valid': valid,
        'max': max,
        'text': r.text,
        'truncated': r.truncated,
        'contains': r.containsSensitiveData,
      });
    }

    for (final body in bodies) {
      for (final secrets in secretSets) {
        redaction(body, secrets, [], {});
      }
      for (final paths in pathSets) {
        redaction(body, ['s3cr3t'], paths, headerSets[2]);
        redaction(body, [], paths, headerSets[1]);
      }
      for (var max = 0; max < 14; max++) {
        redaction(body, [], [], {}, max: max);
      }
      redaction(body, [], [], {}, sensitive: true);
      redaction(body, [], [], {}, valid: false, max: 5);
    }
    out['redact'] = redactions;

    final definitions = <Map<String, dynamic>>[
      {'id': '1', 'source': 'body', 'path': r'$.user', 'operator': 'equals', 'expected': 'ada'},
      {'id': '2', 'source': 'body', 'path': r'$.password', 'operator': 'equals', 'expected': 'zzz'},
      {'id': '3', 'source': 'body', 'path': r'$.a.b[0].c', 'operator': 'equals', 'expected': 'deep'},
      {'id': '4', 'source': 'body', 'path': r'$.x', 'operator': 'equals', 'expected': {'token': 't', 'u': 'has s3cr3t', 'n': 12345}},
      {'id': '5', 'source': 'body', 'path': r'$.num', 'operator': 'equals', 'expected': 5},
      {'id': '6', 'source': 'body', 'path': r'$.long', 'operator': 'equals', 'expected': 'x' * 257},
      {'id': '7', 'source': 'body', 'path': r'$.big', 'operator': 'equals', 'expected': List.filled(200, 1)},
      {'id': '8', 'source': 'body', 'path': r'$.w', 'operator': 'equals', 'expected': List.filled(5, 'y' * 120)},
      {'id': '9', 'source': 'body', 'path': r'$.deep', 'operator': 'equals', 'expected': [[[[[[[[[1]]]]]]]]]},
      {'id': '10', 'source': 'body', 'path': r'$.f', 'operator': 'equals', 'expected': 3.0},
      {'id': '11', 'source': 'body', 'path': r'$.e', 'operator': 'exists'},
      {'id': '12', 'source': 'body', 'path': 'nodollar', 'operator': 'equals', 'expected': 1},
      {'id': '13', 'source': 'body', 'path': r'$..', 'operator': 'equals', 'expected': 1},
      {'id': '14', 'enabled': false, 'source': 'body', 'path': r'$.a', 'operator': 'equals', 'expected': 1},
      {'id': '15', 'source': 'status', 'path': r'$.a', 'operator': 'equals', 'expected': 1},
      {'id': '16', 'source': 'body', 'path': r'$.n', 'operator': 'equals', 'expected': null},
      {'id': '17', 'source': 'body', 'path': r'$.dup', 'operator': 'equals', 'expected': 1},
      {'id': '17', 'source': 'body', 'path': r'$.dup2', 'operator': 'equals', 'expected': 1},
    ];
    out['expected'] = [
      for (final body in bodies)
        for (final secrets in secretSets)
          for (final paths in [pathSets[0], pathSets[1], pathSets[3], pathSets[4]])
            {
              'body': body,
              'secrets': secrets,
              'paths': paths,
              'result': const PipelineResponseRedactor().redactExpectedValues(
                body: body,
                validUtf8: true,
                sensitive: false,
                sensitivePaths: paths,
                secretValues: secrets.toSet(),
                headers: headerSets[1],
                assertions: definitions,
              ),
            },
    ];
    out['expectedAssertions'] = definitions;

    // ---- input sensitivity ----
    const environment = {
      'plain': 'p',
      'secretOne': 'shh',
      'viaSecret': 'x{{secretOne}}',
      'viaVia': '{{viaSecret}}',
      'jsonBits': '{"password":1}',
      'loopA': '{{loopB}}',
      'loopB': '{{loopA}}',
    };
    out['secretKeys'] = (pipelineSecretKeys(environment, {'secretOne'}).toList()..sort());
    final drafts = <Map<String, Object?>>[
      {'url': 'https://a.test/x'},
      {'url': 'https://a.test/x?api_key=1'},
      {'url': 'https://a.test/x?Access-Token={{plain}}'},
      {'url': 'https://a.test/x?ok=1&=token&token'},
      {'url': 'https://a.test/x?to%6Ben=1'},
      {'url': 'https://a.test/x#?token=1'},
      {'url': 'https://a.test/x?q={{secretOne}}'},
      {'url': 'https://a.test/x?q={{viaVia}}'},
      {'url': 'http://[bad?token=1'},
      {'url': '{{plain}}/x?password=1'},
      {'url': 'https://a.test/', 'auth': {'type': 'bearer', 'token': 't'}},
      {'url': 'https://a.test/', 'headers': [header('Cookie', 'c')]},
      {'url': 'https://a.test/', 'headers': [header('Cookie', 'c', false)]},
      {'url': 'https://a.test/', 'headers': [header('X-Ok', '{{secretOne}}')]},
      {'url': 'https://a.test/', 'headers': [header('X-{{secretOne}}', 'v')]},
      {'url': 'https://a.test/', 'body': {'type': 'raw', 'text': 'x'}},
      {'url': 'https://a.test/', 'body': {'type': 'raw', 'text': ''}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': '{"a":{"b":1}}'}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': '{"a":{"client_secret":1}}'}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': '{{jsonBits}}'}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': '{{missing}}'}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': 'not json'}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': ''}},
      {'url': 'https://a.test/', 'body': {'type': 'json', 'text': '${'[' * 70}${']' * 70}'}},
      {'url': 'https://a.test/', 'body': {'type': 'urlEncoded', 'fields': [header('a', '1')]}},
      {'url': 'https://a.test/', 'body': {'type': 'urlEncoded', 'fields': [header('password', '1')]}},
      {'url': 'https://a.test/', 'body': {'type': 'urlEncoded', 'fields': [header('password', '1', false)]}},
      {'url': 'https://a.test/', 'body': {'type': 'formData', 'fields': [header('{{missing}}', '1')]}},
      {'url': 'https://a.test/', 'body': {'type': 'formData', 'fields': [header('a', '{{secretOne}}')]}},
    ];
    final stepOverrides = <List<Map<String, dynamic>>>[
      [],
      [ov('header', key: 'Authorization', value: lit('x'))],
      [ov('header', key: 'X-A', value: lit('x'))],
      [ov('header', key: 'X-A', value: tpl('{{secretOne}}'))],
      [ov('query', key: 'token', value: lit('x'))],
      [ov('query', key: 'q', value: lit('x'))],
      [ov('url', value: lit('https://u.test/?secret=1'))],
      [ov('url', value: lit('https://u.test/?ok=1'))],
      [ov('body', value: lit({'a': [{'Password': 1}]}))],
      [ov('body', value: lit({'a': 1}))],
      [ov('body', value: lit('text'))],
      [ov('body', value: lit(''))],
      [ov('body', op: 'remove')],
      [ov('header', key: 'Authorization', op: 'remove')],
      [ov('query', key: 'a', value: tpl('{{missing}}'))],
    ];
    final sensitivity = <Map<String, Object?>>[];
    final resolver = PipelineValueResolver(
      environment: environment,
      responses: const {},
      secretEnvironmentKeys: pipelineSecretKeys(environment, {'secretOne'}),
    );
    for (final d in drafts) {
      for (final o in stepOverrides) {
        sensitivity.add({
          'draft': d,
          'overrides': o,
          'result': guard(
            () => const PipelineInputSensitivity().containsSecrets(
              PipelineStep(id: 's', name: 'n', requestId: 'r', overrides: o),
              draftOf(d),
              resolver,
            ),
          ),
        });
      }
    }
    out['sensitivity'] = sensitivity;

    // ---- definitions ----
    Map<String, Object?> step(Map<String, Object?> extra) => {
      'id': 's1',
      'name': 'One',
      'requestId': 'r1',
      'kind': 'http_request',
      ...extra,
    };
    final rawDefinitions = <Map<String, dynamic>>[
      {'steps': []},
      {},
      {'steps': 5},
      {'steps': [1]},
      for (final extra in <Map<String, Object?>>[
        {},
        {'enabled': false},
        {'enabled': null},
        {'enabled': 'yes'},
        {'timeoutMs': 5},
        {'timeoutMs': 1.5},
        {'timeoutMs': null},
        {'id': ''},
        {'id': 3},
        {'name': '  '},
        {'requestId': ''},
        {'kind': 'other'},
        {'overrides': null},
        {'overrides': {}},
        {'overrides': [1]},
        {'assertions': [{}]},
        {'sensitivePaths': [['body', 'a', 0]]},
        {'sensitivePaths': [[]]},
        {'sensitivePaths': [['cookies']]},
        {'sensitivePaths': [['body', -1]]},
        {'sensitivePaths': [['body', 1.5]]},
        {'sensitivePaths': 'body'},
      ])
        {'steps': [step(extra)]},
    ];
    out['definitions'] = [
      for (final version in [1, 2])
        // Through JSON, so maps have the types a stored row would have.
        for (final d in rawDefinitions.map((x) => jsonDecode(jsonEncode(x)) as Map<String, dynamic>))
          {
            'version': version,
            'definition': d,
            'result': guard(() {
              final parsed = PipelineDefinition.fromPipeline(
                Pipeline(id: 'p', projectId: 'p', name: 'p', formatVersion: version, revision: 1, definition: d),
              );
              return {
                'steps': [
                  for (final s in parsed.steps)
                    {'id': s.id, 'enabled': s.enabled, 'timeoutMs': s.timeoutMs, 'paths': s.sensitivePaths.length},
                ],
              };
            }),
          },
    ];

    // ---- preflight ----
    final preDrafts = <String, Map<String, Object?>>{
      'ok': {'url': 'https://a.test/x'},
      'vars': {
        'url': '{{host}}/x?q={{q}}&keep=1',
        'headers': [header('X-{{hk}}', '{{hv}}'), header('Authorization', '{{dead}}'), header('X-Off', '{{off}}', false), header('', '{{blankKey}}')],
        'auth': {'type': 'bearer', 'token': '{{tok}}'},
        'body': {'type': 'json', 'text': '{{bodyVar}}'},
      },
      'basic': {
        'url': 'https://a.test/',
        'headers': [header('authorization', '{{dead}}')],
        'auth': {'type': 'basic', 'username': '{{user}}', 'password': '{{pass}}'},
      },
      'apiHeader': {
        'url': 'https://a.test/',
        'headers': [header('x-key', '{{dead}}')],
        'auth': {'type': 'apiKey', 'name': 'X-Key', 'value': '{{kv}}', 'location': 'header'},
      },
      'apiQuery': {
        'url': 'https://a.test/',
        'auth': {'type': 'apiKey', 'name': '{{kn}}', 'value': '{{kv}}', 'location': 'query'},
      },
      'form': {
        'url': 'not a url at all',
        'body': {'type': 'urlEncoded', 'fields': [header('{{fk}}', '{{fv}}'), header(' ', '{{skipped}}'), header('o', '{{off}}', false)]},
      },
      'raw': {'url': 'ftp://a.test/', 'body': {'type': 'raw', 'text': '{{bodyVar}}'}},
    };
    Map<String, Object?> s(String id, {String request = 'ok', List<Object?> overrides = const [], List<Object?> assertions = const [], int? timeout, bool enabled = true}) => {
      'id': id,
      'name': id,
      'requestId': request,
      'kind': 'http_request',
      'enabled': enabled,
      'overrides': overrides,
      'assertions': assertions,
      if (timeout != null) 'timeoutMs': timeout,
    };
    Map<String, Object?> envRef(String k) => {'kind': 'reference', 'source': 'env', 'path': [k]};
    Map<String, Object?> stepRef(String id) => {'kind': 'reference', 'source': 'step', 'stepId': id, 'path': ['body']};
    final scenarios = <String, List<Map<String, Object?>>>{
      'empty': [],
      'allOff': [s('a', enabled: false)],
      'dup': [s('a'), s('a', enabled: false), s('a')],
      'missingRequest': [s('a', request: 'gone')],
      'timeouts': [s('a', timeout: 999), s('b', timeout: 1000), s('c', timeout: 300000), s('d', timeout: 300001)],
      'vars': [s('a', request: 'vars')],
      'varsOverridden': [s('a', request: 'vars', overrides: [
        ov('url', value: lit('https://z.test/')),
        ov('header', key: 'authorization', value: lit('x')),
        ov('header', key: 'x-{{hk}}', value: lit('x')),
        ov('body', value: lit({})),
      ])],
      'varsQuery': [s('a', request: 'vars', overrides: [ov('query', key: 'q', op: 'remove')])],
      'basic': [s('a', request: 'basic')],
      'apiHeader': [s('a', request: 'apiHeader')],
      'apiHeaderOver': [s('a', request: 'apiHeader', overrides: [ov('header', key: 'X-KEY', op: 'remove')])],
      'apiQuery': [s('a', request: 'apiQuery')],
      'form': [s('a', request: 'form')],
      'formBody': [s('a', request: 'form', overrides: [ov('body', value: lit('x'), format: 'raw')])],
      'raw': [s('a', request: 'raw')],
      'formats': [s('a', overrides: [ov('body', value: lit(1), format: 'json'), ov('body', value: lit(1), format: 'raw')])],
      'badOverrides': [s('a', overrides: [
        {'operation': 'set', 'value': lit('x')},
        {'target': {'kind': 'query', 'key': 'a'}, 'operation': 'set'},
        {'target': {'kind': 'query', 'key': 'a'}, 'operation': 'remove', 'value': lit('x')},
        ov('url', op: 'remove'),
        ov('header', key: 'bad name', value: lit('x')),
        ov('header', value: lit('x')),
        ov('query', key: '', value: lit('x')),
        ov('cookie', value: lit('x')),
        {'target': {'kind': 'query', 'key': 'a'}, 'operation': 'add'},
      ])],
      'assertions': [s('a', assertions: [{'id': 'x'}, {'id': 'y', 'source': 'body', 'path': r'$.a', 'operator': 'exists'}, {'enabled': false}])],
      'bindings': [
        s('a', overrides: [ov('query', key: 'a', value: stepRef('b'))]),
        s('b', overrides: [ov('query', key: 'a', value: stepRef('a')), ov('query', key: 'b', value: envRef('nope')), ov('query', key: 'c', value: envRef('nested'))]),
        s('c', enabled: false),
        s('d', overrides: [ov('query', key: 'a', value: stepRef('c')), ov('header', key: 'X', value: tpl('{{steps["d"].response.body}} {{env.host}} {{secretK}}'))]),
        s('e', overrides: [ov('query', key: 'a', value: tpl('{{broken'))]),
      ],
      'destinations': [
        s('a', overrides: [ov('url', value: lit('nonsense here'))]),
        s('b', overrides: [ov('url', value: lit(5))]),
        s('c', overrides: [ov('url', value: tpl('{{host}}/ok'))]),
        s('d', overrides: [ov('url', value: tpl('{{bad}}'))]),
        s('e', overrides: [ov('url', value: tpl('{{nope}}'))]),
        s('f', overrides: [ov('url', value: tpl('{{steps["a"].response.text}}'))]),
        s('g', overrides: [ov('url', value: tpl('{{nested}}'))]),
      ],
    };
    final preflights = <Map<String, Object?>>[];
    const preEnv = {'host': 'https://h.test', 'bad': 'ftp://x', 'nested': '{{deeper}}/x', 'kn': 'key', 'hk': 'hdr', 'q': '1'};
    for (final entry in scenarios.entries) {
      for (final mode in ['full', 'keysOnly']) {
        final definition = {'steps': entry.value};
        preflights.add({
          'name': entry.key,
          'mode': mode,
          'definition': definition,
          'issues': guard(() {
            final parsed = PipelineDefinition([for (final x in entry.value) PipelineStep.fromJson(x)]);
            return [
              for (final issue in const PipelinePreflight().validate(
                parsed,
                availableRequestIds: preDrafts.keys.toSet(),
                environmentKeys: preEnv.keys.toSet(),
                requestDrafts: mode == 'full' ? {for (final d in preDrafts.entries) d.key: draftOf(d.value)} : null,
                environmentValues: mode == 'full' ? preEnv : null,
                missingDeviceSecrets: {'secretK', 'tok'},
              ))
                {'message': issue.message, 'stepId': issue.stepId, 'target': issue.target?.name},
            ];
          }),
        });
      }
    }
    out['preflight'] = preflights;
    out['preflightDrafts'] = preDrafts;

    // ---- diagnostics ----
    final urls = [
      'https://api.test',
      'https://api.test/',
      'https://api.test:443/a/b?x=1&x=2&y=3#f',
      'http://api.test:8080/p?',
      'https://[::1]:9/p?token=1',
      'https://s3cr3t.test/p',
      'https://api.test/p?s3cr3t=1&${List.generate(40, (i) => 'k$i=$i').join('&')}',
      'https://api.test/p?a%20b=1&${'n' * 90}=2&=3&&c',
      'https://API.Test/p?q=${'v' * 8300}',
    ];
    final requestBodies = <String?>[
      null,
      '{"a":1,"password":"p","s":"s3cr3t"}',
      '{bad',
      '[${List.filled(200, 1).join(',')}]',
      '{"a":"${'x' * 9000}"}',
      '[[[[[[[[[1]]]]]]]]]',
      'plain',
    ];
    final headerSetsD = <Map<String, String>>[
      {},
      {'Content-Type': 'application/json; charset=utf-8'},
      {'content-type': 'application/vnd.x+json', 'X-S3CR3T': '1', 'X ${'y' * 90}': '2'},
      {'Content-Type': 'text/plain'},
      {'Content-Type': 'application/x-www-form-urlencoded'},
      {'Content-Type': 'multipart/form-data; boundary=x'},
      {for (var i = 0; i < 40; i++) 'H$i': '$i'},
    ];
    final diagnostics = <Map<String, Object?>>[];
    void diagnose(String url, Map<String, String> headers, String? body, bool sensitive, {Map<String, String>? multipart, String method = 'post'}) {
      final d = const PipelineRequestDiagnosticsBuilder().build(
        request: PreparedRequest(method: method.toUpperCase(), url: Uri.parse(url), headers: headers, body: body, multipartFields: multipart),
        sensitiveInputs: sensitive,
        secretValues: {'s3cr3t'},
      );
      diagnostics.add({
        'url': url,
        'headers': [for (final e in headers.entries) [e.key, e.value]],
        'body': body,
        'multipart': multipart != null,
        'sensitive': sensitive,
        'result': {
          'method': d.method,
          'destination': d.destination,
          'headerCount': d.headerCount,
          'hasBody': d.hasBody,
          'headerNames': d.headerNames,
          'queryNames': d.queryNames,
          'bodyPreview': d.bodyPreview,
          'bodyFormat': d.bodyFormat?.name,
          'invalidJson': d.invalidJson,
          'repeatedQueryTotal': d.repeatedQueryTotal,
          'bodyHidden': d.bodyHidden,
          'bodyOverPreviewLimit': d.bodyOverPreviewLimit,
        },
      });
    }

    for (final url in urls) {
      diagnose(url, {}, null, false);
      diagnose(url, headerSetsD[1], requestBodies[1], true);
    }
    for (final headers in headerSetsD) {
      for (final body in requestBodies) {
        diagnose(urls[0], headers, body, false);
      }
      diagnose(urls[2], headers, null, true);
    }
    diagnose(urls[0], {}, null, false, multipart: {'a': 'b'});
    out['diagnostics'] = diagnostics;

    File('migration/fixtures/pipeline_7b_checks.json').writeAsStringSync(jsonEncode(out));
    expect(out, isNotEmpty);
  });
}
