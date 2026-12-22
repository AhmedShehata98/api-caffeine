// Writes migration/fixtures/pipeline_7b_runner.json from the running Dart code. Run:
//   flutter test test/migration/slice7b_runner_fixtures_test.dart
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/services/response_schema_worker.dart';
import 'package:flutter_test/flutter_test.dart';

/// Answers from a script, keyed by the URL path.
class Scripted implements HttpRequestRepository {
  Scripted(this.script);
  final Map<String, Map<String, Object?>> script;
  final sent = <String>[];

  @override
  Future<Result<HttpResponseResult>> send(
    PreparedRequest request,
    CancelSignal signal, {
    int? maxResponseBytes,
  }) async {
    sent.add(request.url.toString());
    final answer = script[request.url.path]!;
    if (answer['hang'] == true) {
      await signal.whenCancelled;
      return const Result.failure(NetworkFailure('Request cancelled.'));
    }
    if (answer['fail'] == 'transport') {
      return const Result.failure(NetworkFailure('Offline'));
    }
    if (answer['fail'] == 'size') {
      return const Result.failure(ResourceLimitFailure('Too big.'));
    }
    final body = answer['body']! as String;
    return Result.success(
      HttpResponseResult(
        statusCode: answer['status']! as int,
        headers: {
          for (final e in (answer['headers'] as Map? ?? const {}).entries)
            e.key as String: (e.value as List).cast<String>(),
        },
        body: body,
        duration: Duration.zero,
        sizeBytes: utf8.encode(body).length,
        validUtf8: answer['validUtf8'] as bool? ?? true,
      ),
    );
  }
}

Map<String, Object?> step(
  String id, {
  String request = 'a',
  bool enabled = true,
  List<Object?> overrides = const [],
  List<Object?> assertions = const [],
  List<Object?> sensitivePaths = const [],
  int? timeout,
}) => {
  'id': id,
  'name': id,
  'requestId': request,
  'kind': 'http_request',
  'enabled': enabled,
  'overrides': overrides,
  'assertions': assertions,
  'sensitivePaths': sensitivePaths,
  if (timeout != null) 'timeoutMs': timeout,
};

Map<String, Object?> ref(String stepId, List<Object> path) => {
  'kind': 'reference',
  'source': 'step',
  'stepId': stepId,
  'path': path,
};
Map<String, Object?> setQuery(String key, Object? value) => {
  'target': {'kind': 'query', 'key': key},
  'operation': 'set',
  'value': value,
};
Map<String, Object?> setHeader(String key, Object? value) => {
  'target': {'kind': 'header', 'key': key},
  'operation': 'set',
  'value': value,
};
Map<String, Object?> equals(String id, String path, Object? expected) => {
  'id': id,
  'source': 'body',
  'path': path,
  'operator': 'equals',
  'expected': expected,
};
Map<String, Object?> statusIs(String id, Object expected) => {
  'id': id,
  'source': 'status',
  'operator': 'equals',
  'expected': expected,
};

void main() {
  test('write pipeline 7b runner fixtures', () async {
    final requests = <String, Map<String, Object?>>{
      'a': {'url': 'https://api.test/a'},
      'b': {'url': 'https://api.test/b'},
      'c': {'url': '{{base}}/c'},
      'schema': {
        'url': 'https://api.test/a',
        'responseSchemaEnabled': true,
        'responseSchemaSource':
            '{"200":{"type":"object","required":["nope"]}}',
      },
      'secretHeader': {
        'url': 'https://api.test/a',
        'headers': [
          {'key': 'Authorization', 'value': 'Bearer {{key}}', 'enabled': true},
        ],
      },
    };
    HttpRequestDraft draft(Map<String, Object?> j) => HttpRequestDraft(
      url: j['url']! as String,
      headers: [
        for (final h in (j['headers'] as List? ?? const []))
          KeyValue(
            key: (h as Map)['key'] as String,
            value: h['value'] as String,
          ),
      ],
      responseSchemaEnabled: j['responseSchemaEnabled'] as bool? ?? false,
      responseSchemaSource: j['responseSchemaSource'] as String? ?? '',
    );

    const environment = {'base': 'https://api.test', 'key': 'envsecret'};
    final ok = <String, Object?>{
      'status': 200,
      'body': '{"token":"tok-1","items":[{"id":7}],"note":null}',
      'headers': {
        'content-type': ['application/json'],
        'x-next': ['abc'],
      },
    };
    Map<String, Object?> plain(int status, String body, {bool utf = true}) => {
      'status': status,
      'body': body,
      'validUtf8': utf,
    };
    final base = <String, Map<String, Object?>>{
      '/a': ok,
      '/b': plain(200, '{"seen":"tok-1","key":"envsecret"}'),
      '/c': plain(204, ''),
    };

    final scenarios = <Map<String, Object?>>[
      {'name': 'passes', 'steps': [step('1'), step('2', request: 'b'), step('3', request: 'c')]},
      {'name': 'disabled', 'steps': [step('1', enabled: false), step('2')]},
      {
        'name': 'chain',
        'steps': [
          step('1'),
          step('2', request: 'b', overrides: [
            setQuery('t', ref('1', ['body', 'token'])),
            setQuery('i', ref('1', ['body', 'items', 0, 'id'])),
            setQuery('s', ref('1', ['status'])),
            setHeader('X-Next', ref('1', ['headers', 'x-next', 0])),
            setQuery('n', ref('1', ['body', 'note'])),
          ]),
        ],
      },
      {
        'name': 'bindingMissing',
        'steps': [step('1'), step('2', request: 'b', overrides: [setQuery('t', ref('1', ['body', 'gone']))]), step('3')],
      },
      {
        'name': 'markedPath',
        'steps': [
          step('1', sensitivePaths: [['body', 'token']]),
          step('2', request: 'b', overrides: [setQuery('t', ref('1', ['body', 'token']))]),
          step('3', request: 'b', overrides: [setQuery('t', ref('2', ['body', 'seen']))]),
        ],
      },
      {
        'name': 'markedStatus',
        'steps': [step('1', sensitivePaths: [['status']], assertions: [statusIs('s', 200)])],
      },
      {'name': 'secretInput', 'secretKeys': ['key'], 'steps': [step('1', request: 'secretHeader', assertions: [equals('t', r'$.token', 'tok-1')])]},
      {'name': 'secretEcho', 'secretKeys': ['key'], 'steps': [step('1', request: 'b', assertions: [equals('k', r'$.key', 'envsecret'), equals('s', r'$.seen', 'tok-1')])]},
      {
        'name': 'assertFail',
        'steps': [
          step('1', assertions: [equals('x', r'$.token', 'other'), equals('y', r'$.items[0].id', 7), {'id': 'z', 'source': 'body', 'path': r'$.note', 'operator': 'exists'}]),
          step('2'),
        ],
      },
      {'name': 'defaultStatus', 'script': {'/a': plain(500, 'boom')}, 'steps': [step('1'), step('2')]},
      {'name': 'statusRange', 'script': {'/a': plain(302, 'x')}, 'steps': [step('1', assertions: [statusIs('r', {'min': 200, 'max': 299})])]},
      {'name': 'transport', 'script': {'/a': {'fail': 'transport'}}, 'steps': [step('1'), step('2')]},
      {'name': 'tooBig', 'script': {'/a': {'fail': 'size'}}, 'steps': [step('1')]},
      {'name': 'invalidUtf8', 'script': {'/a': plain(200, 'ab\ufffd', utf: false)}, 'steps': [step('1'), step('2', request: 'b', overrides: [setQuery('t', ref('1', ['text']))])]},
      {'name': 'notJson', 'script': {'/a': plain(200, 'hello')}, 'steps': [step('1'), step('2', request: 'b', overrides: [setQuery('t', ref('1', ['body', 'x']))])]},
      {'name': 'schema', 'steps': [step('1', request: 'schema'), step('2')]},
      {'name': 'timeout', 'script': {'/a': {'hang': true}}, 'steps': [step('1', timeout: 1000), step('2')]},
      {'name': 'cancelled', 'cancel': true, 'script': {'/a': {'hang': true}}, 'steps': [step('1'), step('2'), step('3', enabled: false)]},
      {'name': 'cancelledBefore', 'cancelBefore': true, 'steps': [step('1'), step('2')]},
      {'name': 'unauthorized', 'deny': ['b'], 'steps': [step('1'), step('2', request: 'b'), step('3')]},
      {'name': 'preflight', 'steps': [step('1', request: 'gone')]},
      {'name': 'badDefinition', 'steps': [{'id': '1'}]},
      {'name': 'shortTimeout', 'defaultMs': 500, 'steps': [step('1')]},
    ];

    final out = <Map<String, Object?>>[];
    for (final scenario in scenarios) {
      final script = {
        ...base,
        ...?(scenario['script'] as Map<String, Map<String, Object?>>?),
      };
      final transport = Scripted(script);
      final runner = PipelineRunner(
        HeadlessRequestService(transport, ResponseSchemaWorker()),
      );
      final cancellation = CancelSignal();
      if (scenario['cancelBefore'] == true) cancellation.cancel();
      final deny = (scenario['deny'] as List?) ?? const [];
      final events = <String>[];
      final definition = {'steps': scenario['steps']};
      final result = await runner.run(
        pipeline: Pipeline(
          id: 'p-${scenario['name']}',
          projectId: 'p',
          name: 'p',
          formatVersion: 1,
          revision: 1,
          definition: jsonDecode(jsonEncode(definition)) as Map<String, dynamic>,
        ),
        requestDrafts: {for (final r in requests.entries) r.key: draft(r.value)},
        environment: environment,
        secretEnvironmentKeys: {...?(scenario['secretKeys'] as List<String>?)},
        defaultTimeout: Duration(milliseconds: scenario['defaultMs'] as int? ?? 30000),
        cancellation: cancellation,
        authorize: (id) async => deny.contains(id)
            ? const Result.failure(ValidationFailure('no'))
            : const Result.success(null),
        onStep: (r) {
          events.add('${r.stepId}:${r.status.name}');
          if (scenario['cancel'] == true && r.status == PipelineStepStatus.running) {
            Timer(const Duration(milliseconds: 50), cancellation.cancel);
          }
        },
      );
      out.add({
        'name': scenario['name'],
        'definition': definition,
        'script': script,
        'secretKeys': scenario['secretKeys'] ?? const [],
        'deny': deny,
        'cancel': scenario['cancel'] ?? false,
        'cancelBefore': scenario['cancelBefore'] ?? false,
        'defaultMs': scenario['defaultMs'] ?? 30000,
        'events': events,
        'sent': transport.sent,
        'error': result.failureOrNull?.message,
        'result': switch (result.valueOrNull) {
          null => null,
          final run => {
            'status': run.status.name,
            'steps': [
              for (final s in run.steps)
                {
                  'stepId': s.stepId,
                  'status': s.status.name,
                  'failure': s.failure?.name,
                  'skipReason': s.skipReason?.name,
                  'httpStatus': s.httpStatus,
                  'sensitiveInputs': s.sensitiveInputs,
                  'preview': switch (s.responsePreview) {
                    null => null,
                    final p => [p.text, p.truncated, p.containsSensitiveData],
                  },
                  'assertions': [
                    for (final a in s.assertions)
                      [a.status.name, a.isStatus, a.expected, a.actual],
                  ],
                  'destination': s.request?.destination,
                  'queryNames': s.request?.queryNames,
                  'schema': switch (s.schema) {
                    null => null,
                    final x => [x.status.name, x.incomplete],
                  },
                },
            ],
          },
        },
      });
    }
    File('migration/fixtures/pipeline_7b_runner.json').writeAsStringSync(
      jsonEncode({'requests': requests, 'environment': environment, 'scenarios': out}),
    );
  }, timeout: const Timeout(Duration(minutes: 2)));
}
