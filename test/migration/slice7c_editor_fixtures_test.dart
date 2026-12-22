// Writes migration/fixtures/pipeline_7c_editor.json from the running Dart code. Run:
//   flutter test test/migration/slice7c_editor_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_settings.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> copy(Object value) => jsonDecode(jsonEncode(value)) as Map<String, dynamic>;

Pipeline pipeline(int version, Map<String, Object?> definition) => Pipeline(
  id: 'p',
  projectId: 'p',
  name: 'p',
  formatVersion: version,
  revision: 1,
  definition: copy(definition),
);

Map<String, Object?> step(String id, {Object? overrides, Map<String, Object?> more = const {}}) => {
  'id': id,
  'name': 'Step $id',
  'requestId': 'r',
  'kind': 'http_request',
  if (overrides != null) 'overrides': overrides,
  ...more,
};

Map<String, Object?> over(String kind, String? key, String operation, [Object? value]) => {
  'target': {'kind': kind, if (key != null) 'key': key},
  'operation': operation,
  if (value != null) 'value': value,
};

void main() {
  test('write pipeline 7c editor fixtures', () {
    const request = SavedRequest(
      id: 'r9',
      collectionId: 'c',
      name: 'Added',
      draft: HttpRequestDraft(),
      position: 0,
      version: 1,
    );
    final three = <String, Object?>{
      'other': true,
      'steps': [
        step('a', more: {'extra': 1, 'timeoutMs': 2000}),
        step('b'),
        step('c', overrides: [over('query', 'q', 'set', {'kind': 'literal', 'value': 1})]),
      ],
    };
    final definitions = <(int, Map<String, Object?>)>[
      (1, three),
      (2, three),
      (1, {'steps': [step('a'), step('a')]}),
      (1, {'steps': [{'id': 'a'}]}),
      (1, {'nothing': 1}),
    ];
    final editor = PipelineStepEditor();
    final edits = <Map<String, Object?>>[];
    for (final (version, definition) in definitions) {
      final p = pipeline(version, definition);
      void add(Map<String, Object?> edit, Result<Map<String, dynamic>> result, [String? newId]) {
        Object? out;
        if (result case Success(:final value)) {
          var text = jsonEncode(value);
          if (newId != null) {
            final old = (definition['steps']! as List).map((s) => (s as Map)['id']).toSet();
            final made = [
              for (final s in value['steps'] as List) (s as Map)['id'] as String,
            ].firstWhere((id) => !old.contains(id));
            text = text.replaceAll(made, newId);
            // The webview picks the copy's name; Dart's is passed through.
            final twin = (jsonDecode(text)['steps'] as List).firstWhere((s) => (s as Map)['id'] == newId) as Map;
            edit['name'] = twin['name'];
          }
          out = jsonDecode(text);
        } else if (result case Err(:final failure)) {
          out = failure.message;
        }
        edits.add({'version': version, 'definition': definition, 'edit': edit, 'result': out});
      }

      add({'kind': 'add', 'stepId': 'new', 'name': 'Added', 'requestId': 'r9'}, editor.add(p, request), 'new');
      for (final id in ['a', 'c', 'zz']) {
        add({'kind': 'remove', 'stepId': id}, editor.remove(p, id));
        add({'kind': 'replaceRequest', 'stepId': id, 'requestId': 'r9'}, editor.replaceRequest(p, id, request));
        add({'kind': 'duplicate', 'stepId': id, 'newId': 'new', 'name': ''}, editor.duplicate(p, id), 'new');
        add({'kind': 'setEnabled', 'stepId': id, 'enabled': false}, editor.setEnabled(p, id, false));
        add({'kind': 'rename', 'stepId': id, 'name': 'Renamed'}, editor.rename(p, id, 'Renamed'));
        for (final ms in <int?>[null, 999, 1000, 300000, 300001]) {
          add({'kind': 'setTimeout', 'stepId': id, 'timeoutMs': ms}, editor.setTimeout(p, id, ms));
        }
        for (final index in [0, 1, 2, 3]) {
          add({'kind': 'move', 'stepId': id, 'index': index}, editor.move(p, id, index));
        }
      }
    }

    Map<String, Object?> ref(String id) => {
      'kind': 'reference',
      'source': 'step',
      'stepId': id,
      'path': ['body', 'x'],
    };
    final dependents = <Map<String, Object?>>[];
    for (final definition in <Map<String, Object?>>[
      {
        'steps': [
          step('a'),
          step('b', overrides: [over('query', 'q', 'set', ref('a'))]),
          step('c', overrides: [over('header', 'h', 'set', {'kind': 'template', 'text': '{{steps.a.response.text}}'})]),
          step('d', overrides: [over('query', 'q', 'remove', ref('a'))]),
          step('e', overrides: [over('query', 'q', 'set', ref('b'))]),
        ],
      },
      {'steps': [step('a', overrides: [over('query', 'q', 'set', {'kind': 'template', 'text': '{{broken'})])]},
      {'steps': [{'id': 'a'}]},
    ]) {
      for (final id in ['a', 'b', 'zz']) {
        final result = editor.dependents(pipeline(1, definition), id);
        dependents.add({
          'definition': definition,
          'stepId': id,
          'result': result.valueOrNull ?? (result as Err<List<String>>).failure.message,
        });
      }
    }

    Map<String, Object?> draft({
      Map<String, Object?> auth = const {'type': 'none'},
      String type = 'none',
      String text = '',
      List<(String, bool)> headers = const [],
    }) => {
      'auth': auth,
      'body': {'type': type, 'text': text},
      'headers': [
        for (final (key, enabled) in headers) {'key': key, 'value': 'v', 'enabled': enabled},
      ],
    };
    HttpRequestDraft toDart(Map<String, Object?> j) {
      final auth = j['auth']! as Map<String, Object?>;
      final body = j['body']! as Map<String, Object?>;
      return HttpRequestDraft(
        auth: switch (auth['type']) {
          'bearer' => const BearerAuth(token: 't'),
          'basic' => const BasicAuth(username: 'u', password: 'p'),
          'apiKey' => ApiKeyAuth(
            name: auth['name']! as String,
            value: 'v',
            location: auth['location'] == 'query' ? ApiKeyLocation.query : ApiKeyLocation.header,
          ),
          _ => const NoAuth(),
        },
        body: RequestBody(
          type: BodyType.values.byName(body['type']! as String),
          text: body['text']! as String,
        ),
        headers: [
          for (final h in j['headers']! as List)
            KeyValue(key: (h as Map)['key'] as String, value: 'v', enabled: h['enabled'] as bool),
        ],
      );
    }

    Map<String, Object?> key(String name, [String location = 'header']) => {
      'type': 'apiKey',
      'name': name,
      'location': location,
    };
    final drafts = [
      draft(),
      draft(auth: {'type': 'bearer'}),
      draft(auth: {'type': 'basic'}, type: 'formData'),
      draft(auth: key(' X-Key ')),
      draft(auth: key('Content-Type')),
      draft(auth: key('{{k}}')),
      draft(auth: key('q', 'query'), type: 'urlEncoded'),
      draft(type: 'json'),
      draft(type: 'json', text: ' \n'),
      draft(type: 'json', text: '{}'),
      draft(type: 'raw', text: 'x'),
      draft(type: 'raw'),
      draft(headers: [('CONTENT-TYPE', true)]),
      draft(headers: [('content-type', false)], type: 'json', text: '1'),
      draft(headers: [('{{h}}', true)]),
    ];
    final overrideSets = <List<Map<String, Object?>>>[
      [],
      [over('header', 'authorization', 'set', 'x')],
      [over('header', 'AUTHORIZATION', 'set', 'x'), over('header', 'Authorization', 'remove')],
      [over('header', 'x-key', 'remove')],
      [over('query', 'q', 'set', 'x')],
      [over('query', 'Q', 'remove')],
      [over('header', 'content-type', 'set', 'x')],
      [over('header', 'Content-Type', 'remove')],
      [over('body', null, 'set', 'x')],
      [over('body', null, 'remove')],
    ];
    final settings = <Map<String, Object?>>[];
    for (final d in drafts) {
      for (final overrides in overrideSets) {
        final s = step('s', overrides: overrides);
        final inherited = PipelineInheritedSettings(PipelineStep.fromJson(copy(s)), toDart(d));
        settings.add({
          'draft': d,
          'step': s,
          'result': [inherited.authSummary, inherited.contentTypeSource],
        });
      }
    }

    final destinations = [
      for (final url in [
        'https://api.test',
        'https://api.test/',
        'http://user:pw@api.test:8080/a/b?x=1#f',
        'https://API.Test:443/x',
        'ftp://api.test/x',
        'api.test/x',
        '/relative',
        '',
        '{{base}}/x',
        'https://api.test/{{id}}',
        'https://[::1]:3000/x?y',
        'https://api.test?',
        'not a url',
      ])
        {'url': url, 'result': const PipelineRequestDiagnosticsBuilder().savedDestination(url)},
    ];

    File('migration/fixtures/pipeline_7c_editor.json').writeAsStringSync(
      jsonEncode({
        'edits': edits,
        'dependents': dependents,
        'settings': settings,
        'destinations': destinations,
      }),
    );
  });
}
