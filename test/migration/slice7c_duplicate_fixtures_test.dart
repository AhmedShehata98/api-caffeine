// Writes migration/fixtures/pipeline_7c.json from the running Dart code. Run:
//   flutter test test/migration/slice7c_duplicate_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_duplicator.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, Object?> step(String id, [Object? overrides]) => {
  'id': id,
  'name': id,
  'requestId': 'r',
  'kind': 'http_request',
  'extra': {'kept': true},
  if (overrides != null) 'overrides': overrides,
};
Map<String, Object?> set(Object? value) => {
  'target': {'kind': 'query', 'key': 'q'},
  'operation': 'set',
  'value': value,
};
Map<String, Object?> template(String text) => {'kind': 'template', 'text': text};
Map<String, Object?> reference(String id) => {
  'kind': 'reference',
  'source': 'step',
  'stepId': id,
  'path': ['body', 'a', 0],
};

void main() {
  test('write pipeline 7c fixtures', () {
    final definitions = <Map<String, Object?>>[
      {'steps': []},
      {'steps': [step('a'), step('b')], 'other': 1},
      {
        'steps': [
          step('a'),
          step('b', [
            set(reference('a')),
            set(reference('zz')),
            set(template('x {{steps.a.response.body.t}} y {{env.k}} {{steps["a"].response.headers["x-y"][0]}}')),
            set(template('{{ steps.a.response.status }} {{steps.zz.response.text}} \u00fc{{steps.b.response.body["q\\"k"]}}')),
            set({'kind': 'literal', 'value': '{{steps.a.response.body}}'}),
            set({'nested': [reference('a'), {'deep': template('{{steps.a.response.text}}')}], 'n': 5}),
            {'target': {'kind': 'query', 'key': 'r'}, 'operation': 'remove'},
          ]),
        ],
      },
      {'steps': [step('later', [set(reference('after'))]), step('after')]},
      {'steps': [step('a'), step('a')]},
      {'steps': [step('a', [set(template('{{broken'))])]},
      {'steps': [step('a', [set({'kind': 'template', 'text': 3})])]},
      {'steps': [step('a', [set({'kind': 'reference'})])]},
      {'steps': [step('a', [set('plain')])]},
      {'steps': [{'id': 'a'}]},
    ];
    final out = <Map<String, Object?>>[];
    for (final version in [1, 2]) {
      for (final d in definitions) {
        final json = jsonDecode(jsonEncode(d)) as Map<String, dynamic>;
        final steps = json['steps'] as List;
        final ids = [for (var i = 0; i < steps.length; i++) 'new$i'];
        Object? result;
        try {
          final copy = PipelineDuplicator().duplicate(
            Pipeline(id: 'p', projectId: 'p', name: 'p', formatVersion: version, revision: 1, definition: json),
          );
          // Dart picks random IDs: put ours in their place.
          var text = jsonEncode(copy);
          final made = [for (final s in copy['steps'] as List) (s as Map)['id'] as String];
          for (var i = 0; i < made.length; i++) {
            text = text.replaceAll(made[i], ids[i]);
          }
          result = jsonDecode(text);
        } on FormatException {
          result = 'error';
        }
        out.add({'version': version, 'definition': d, 'ids': ids, 'result': result});
      }
    }
    File('migration/fixtures/pipeline_7c.json').writeAsStringSync(jsonEncode({'duplicates': out}));
  });
}
