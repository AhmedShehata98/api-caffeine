// Writes migration/fixtures/pipeline_7c_overrides.json from the running Dart code. Run:
//   flutter test test/migration/slice7c_overrides_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_editable_bindings.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sensitive_paths.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_draft.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_body_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_header_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_url_override.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:flutter_test/flutter_test.dart';

Object? outcome(Result<Map<String, dynamic>> Function() build) {
  try {
    final result = build();
    return switch (result) {
      Success(:final value) => value,
      Err(:final failure) => failure.message,
    };
  } on ArgumentError {
    // A broken percent escape escapes Dart's FormatException handling.
    return 'Invalid URL or variable expression.';
  }
}

void main() {
  test('write pipeline 7c override fixtures', () {
    const header = PipelineHeaderOverride();
    const query = PipelineQueryOverride();
    const url = PipelineUrlOverride();
    const body = PipelineBodyOverride();
    final overrides = <Map<String, Object?>>[];
    void add(Map<String, Object?> input, Result<Map<String, dynamic>> Function() build) =>
        overrides.add({'input': input, 'result': outcome(build)});

    const values = [
      'plain',
      '',
      '{{token}}',
      'Bearer {{env.token}}',
      'bearer {{steps["a"].response.body.x}}',
      'x {{token}}',
      '{{token}} x',
      '{{a}}{{b}}',
      '{{',
      '{{ }}',
      '{{steps.a}}',
      'line\nbreak',
    ];
    for (final name in ['X-Trace', ' Authorization ', 'cookie', 'x-api-key', 'bad name', '', 'é', "a!#\$%&'*+.^_`|~-"]) {
      for (final value in values) {
        add({'kind': 'header', 'name': name, 'remove': false, 'value': value}, () => header.set(name, value));
      }
      add({'kind': 'header', 'name': name, 'remove': true, 'value': 'x'}, () => header.suppress(name));
    }
    for (final name in ['q', ' spaced ', 'api_key', 'Access-Token', '  ', '', 'a\nb']) {
      for (final value in values) {
        add({'kind': 'query', 'name': name, 'remove': false, 'value': value}, () => query.set(name, value));
      }
      add({'kind': 'query', 'name': name, 'remove': true, 'value': 'x'}, () => query.suppress(name));
    }
    for (final value in [
      '', '  ', 'https://example.com', ' http://example.com/a?b=1 ', 'HTTP://Example.com',
      'ftp://example.com', 'example.com', '/relative', '//host/x', 'https://', 'https:///x',
      'mailto:a@b.com', '1http://x', 'ht tp://x', 'https://user:pw@example.com',
      'https://@example.com', 'https://example.com:abc', 'https://example.com:8080/x',
      'https://[::1]:80/', 'https://[::1/', 'https://example.com?token=abc',
      'https://example.com?token={{t}}', 'https://example.com?token={{t}}x',
      'https://example.com?api%5Fkey=1', 'https://example.com?token=', 'https://example.com?token',
      'https://example.com?q=a+b&password=%7B%7Bp%7D%7D', 'https://example.com/%zz',
      'https://example.com?a=%', '{{baseUrl}}/path', '{{baseUrl}}', 'https://{{host}}/x',
      '{{scheme}}://x', 'https://example.com:{{port}}/', 'https://{{user}}@example.com',
      'https://example.com/#token=abc', 'https://exa mple.com/a b', 'pipelinevariable0placeholder',
      'https://x.com/pipelinevariable0placeholder?token={{a}}', 'https://example.com/{{',
      'https://example.com\n/x', 'localhost:3000/x',
    ]) {
      add({'kind': 'url', 'value': value}, () => url.set(value));
    }
    final deep = '${'[' * 65}${']' * 65}';
    final atLimit = '${'[' * 64}${']' * 64}';
    for (final text in [
      '{}', '[]', '1', '1.5', '"a"', 'null', '{', "{'a':1}", '', deep, atLimit,
      '{"a":"{{x}}","b":"x {{y}}","c":["{{env[\\"a b\\"]}}",2,true,null]}',
      '{"a":"{{steps[\\"s 1\\"].response.body.items[0].id}}"}',
      '{"a":"{{"}', '{"a":"{{steps.x}}"}',
      '{"password":"x"}', '{"password":""}', '{"password":null}', '{"password":"{{p}}"}',
      '{"password":"a {{p}}"}', '{"password":1}', '{"nested":[{"api_key":"k"}]}',
      '{"token":{"a":1}}', '{"b":1,"a":2}',
    ]) {
      for (final bindings in [true, false]) {
        add(
          {'kind': 'jsonBody', 'text': text, 'interpretBindings': bindings},
          () => body.json(text, interpretBindings: bindings),
        );
      }
    }
    for (final text in ['', 'a {{b}}', '{{', '{{steps.x}}', 'password=1']) {
      add({'kind': 'rawBody', 'text': text}, () => body.raw(text));
    }
    add({'kind': 'removeBody'}, () => Result.success(body.suppress()));

    final assertions = <Map<String, Object?>>[];
    void assertion(String source, String operator, String path, String expected, String maximum, [bool enabled = true]) {
      assertions.add({
        'input': {
          'id': 'a_1', 'source': source, 'operator': operator, 'enabled': enabled,
          'path': path, 'expected': expected, 'maximum': maximum,
        },
        'result': outcome(
          () => const PipelineAssertionDraft().build(
            id: 'a_1', source: source, operator: operator, enabled: enabled,
            path: path, expected: expected, maximum: maximum,
          ),
        ),
      });
    }
    for (final expected in ['200', ' 201 ', '99', '600', 'abc', '', '+200', '200.0']) {
      assertion('status', 'equals', r'$', expected, '299');
      assertion('status', 'in_range', r'$', expected, '299');
    }
    for (final maximum in ['199', '600', '', 'x']) {
      assertion('status', 'in_range', r'$', '200', maximum, false);
    }
    for (final path in [r'$', r'$.a', r' $.a.b[0] ', r'$["x y"]', 'a', r'$.', r'$.password', r'$.__proto__', '']) {
      for (final expected in ['null', '1', '"s"', '{"a":1}', '{"token":"x"}', 'x', '{{a}}', '"{{a}}"']) {
        assertion('body', 'equals', path, expected, '');
      }
      assertion('body', 'exists', path, 'ignored', '');
    }
    assertion('other', 'equals', r'$', '1', '');
    assertion('status', 'exists', r'$', '200', '');

    final editable = <Map<String, Object?>>[];
    void edit(Map<String, dynamic> item, BodyType type) {
      final value = body.editable(item, type);
      editable.add({
        'override': item,
        'type': type.name,
        'result': value == null
            ? null
            : {'text': value.text, 'interpretBindings': value.interpretBindings},
      });
    }
    for (final entry in overrides) {
      final result = entry['result'];
      if (result is Map<String, dynamic> && (result['target'] as Map)['kind'] == 'body') {
        edit(result, BodyType.json);
        edit(result, BodyType.raw);
      }
    }
    for (final value in <Object?>[
      {'a': 1}, {'kind': 'literal'}, {'kind': 'template', 'text': 'x'}, 'bare', null,
      {'a': {'kind': 'reference', 'source': 'env', 'path': ['k']}},
      {'a': {'kind': 'reference', 'source': 'nope', 'path': []}},
    ]) {
      edit({'target': {'kind': 'body'}, 'operation': 'set', 'bodyFormat': 'json', 'value': value}, BodyType.json);
      edit({'target': {'kind': 'body'}, 'operation': 'set', 'bodyFormat': 'raw', 'value': value}, BodyType.none);
    }

    final editor = PipelineStepEditor();
    final definition = <String, Object?>{
      'steps': [
        {
          'id': 's', 'name': 'S', 'requestId': 'r', 'kind': 'http_request',
          'overrides': [
            {'target': {'kind': 'header', 'key': 'X-A'}, 'operation': 'remove'},
            {'target': {'kind': 'query', 'key': 'q'}, 'operation': 'remove'},
            {'target': {'kind': 'url'}, 'operation': 'remove'},
            {'target': {'kind': 'body'}, 'operation': 'remove'},
          ],
          'assertions': [
            {'id': 'a_1', 'source': 'status', 'operator': 'equals', 'expected': 200},
          ],
          'sensitivePaths': [['body', 'a']],
        },
        {'id': 't', 'name': 'T', 'requestId': 'r', 'kind': 'http_request'},
      ],
    };
    Pipeline pipeline() => Pipeline(
      id: 'p', projectId: 'p', name: 'p', formatVersion: 1, revision: 1,
      definition: jsonDecode(jsonEncode(definition)) as Map<String, dynamic>,
    );
    final edits = <Map<String, Object?>>[];
    void change(Map<String, Object?> edit, Result<Map<String, dynamic>> result) =>
        edits.add({'definition': definition, 'edit': edit, 'result': outcome(() => result)});
    for (final step in ['s', 't']) {
      for (final (kind, key) in [('header', 'x-a'), ('header', 'X-B'), ('query', 'Q'), ('query', 'q'), ('url', ''), ('body', '')]) {
        final item = <String, dynamic>{
          'target': {'kind': kind, if (key.isNotEmpty) 'key': key},
          'operation': 'remove',
        };
        change({'kind': 'setOverride', 'stepId': step, 'item': item}, switch (kind) {
          'header' => editor.setHeaderOverride(pipeline(), step, item),
          'query' => editor.setQueryOverride(pipeline(), step, item),
          'url' => editor.setUrlOverride(pipeline(), step, item),
          _ => editor.setBodyOverride(pipeline(), step, item),
        });
        change({'kind': 'resetOverride', 'stepId': step, 'target': kind, 'name': key.isEmpty ? null : key}, switch (kind) {
          'header' => editor.resetHeaderOverride(pipeline(), step, key),
          'query' => editor.resetQueryOverride(pipeline(), step, key),
          'url' => editor.resetUrlOverride(pipeline(), step),
          _ => editor.resetBodyOverride(pipeline(), step),
        });
      }
      for (final item in <Map<String, dynamic>>[
        {'id': 'a_1', 'source': 'status', 'operator': 'equals', 'expected': 201, 'enabled': false},
        {'id': 'a_2', 'source': 'body', 'operator': 'exists', 'path': r'$.a', 'enabled': true},
        {'id': 'a_3', 'source': 'status', 'operator': 'nope'},
        {'id': 'a_4', 'source': 'status', 'operator': 'equals', 'expected': 200, 'enabled': 'yes'},
      ]) {
        change({'kind': 'saveAssertion', 'stepId': step, 'assertion': item}, editor.saveAssertion(pipeline(), step, item));
      }
      for (final id in ['a_1', 'a_9']) {
        change({'kind': 'removeAssertion', 'stepId': step, 'assertionId': id}, editor.removeAssertion(pipeline(), step, id));
      }
      for (final text in ['', 'body.a', 'body.data.token\nheaders["X-Session"]\r\ntext\n', 'body\nbody', 'nope', 'headers.a.b', 'status']) {
        final parsed = const PipelineSensitivePaths().parse(text);
        change({'kind': 'setSensitivePaths', 'stepId': step, 'text': text}, switch (parsed) {
          Success(:final value) => editor.setSensitivePaths(pipeline(), step, value),
          Err(:final failure) => Result.failure(failure),
        });
      }
    }

    final bindings = <Map<String, Object?>>[];
    for (final (text, json) in [
      ('a {{x}} b {{steps["s"].response.status}}', false),
      ('é😀 {{x}}', false),
      ('{{', false),
      ('none', false),
      ('{"a":"{{x}}","{{key}}" : 1,"b":"é😀 {{y}} \\n {{z}}"}', true),
      ('{"a":"\\u00e9\\ud83d\\ude00{{x}}\\"{{y}}"}', true),
      ('{"a":"{{x}}', true),
      ('{"a":"{{","b":"{{ok}}"}', true),
      ('{{x}}', true),
    ]) {
      bindings.add({
        'text': text,
        'json': json,
        'result': [for (final b in editablePipelineBindings(text, json: json)) [b.start, b.end]],
      });
    }
    final schemas = <Map<String, Object?>>[];
    for (final source in [
      '',
      'nope',
      '{"type":"object","properties":{"a":{"type":"string"},"b":{"type":"array","items":{"properties":{"c":{}}}},"__proto__":{"type":"string"},"x y":{"type":["string"]},"bad":1}}',
      '{"items":{"properties":{"id":{"type":"number"}}}}',
    ]) {
      schemas.add({
        'source': source,
        'result': [for (final f in pipelineSchemaFields(source)) [f.path, f.type]],
      });
    }

    final samples = <Map<String, Object?>>[];
    for (final source in [
      '',
      'nope',
      '1',
      '{"a":"[redacted]","b":null,"c":true,"d":1.5,"e":"x","f":[1,{"g":2}],"h":{},"[redacted]":1,"__proto__":{"x":1}}',
      '[{"id":1},{"id":2}]',
      '{"a":[${List.filled(120, 1).join(',')}],"z":1}',
      '${'{"a":' * 20}1${'}' * 20}',
      '${'[' * 65}${']' * 65}',
      '{"a":"${'x' * 65536}"}',
    ]) {
      samples.add({
        'source': source,
        'result': [
          for (final f in pipelineSampleFields(PipelineResponsePreview(source, truncated: false)))
            [f.path, f.type],
        ],
      });
    }

    File('migration/fixtures/pipeline_7c_overrides.json').writeAsStringSync(
      '${const JsonEncoder.withIndent(' ').convert({
        'overrides': overrides,
        'assertions': assertions,
        'editable': editable,
        'edits': edits,
        'bindings': bindings,
        'schemas': schemas,
        'samples': samples,
      })}\n',
    );
  });
}
