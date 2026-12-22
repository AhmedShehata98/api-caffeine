// Writes migration/fixtures/workspace.json from the running Dart code. Run:
//   flutter test test/migration/slice4_fixtures_test.dart
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/app/shell/sidebar/sidebar_filter.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/collections/models/collection.dart';
import 'package:api_caffeine/modules/collections/services/collection_service.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/environments/services/variable_resolver.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/saved_request.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/fake_backend.dart';

Map<String, Object?> variableJson(EnvironmentVariable v) => {
  'id': v.id,
  'key': v.key,
  'value': v.value,
  'secret': v.secret,
  'enabled': v.enabled,
  'missingOnDevice': v.missingOnDevice,
};

EnvironmentVariable variableFrom(Map<String, dynamic> j) => EnvironmentVariable(
  id: j['id'] as String?,
  key: j['key'] as String? ?? '',
  value: j['value'] as String? ?? '',
  secret: j['secret'] as bool? ?? false,
  enabled: j['enabled'] as bool? ?? true,
  missingOnDevice: j['missingOnDevice'] as bool? ?? false,
);

void main() {
  test('write workspace fixtures', () async {
    // ---- variable resolution -------------------------------------------
    final resolverCases = <Map<String, Object?>>[
      {'values': {'a': '1'}, 'input': 'x {{a}} y'},
      {'values': {'a': '1'}, 'input': '{{ a }}'},
      {'values': {'a': '1'}, 'input': '{{b}}'},
      {'values': {'a': '{{b}}', 'b': 'deep'}, 'input': '{{a}}/z'},
      {'values': {'a': '{{b}}', 'b': '{{a}}'}, 'input': '{{a}}'},
      {'values': {'a': '{{a}}'}, 'input': '{{a}}'},
      {'values': {'a': ''}, 'input': 'p{{a}}q'},
      {'values': <String, String>{}, 'input': '{{x}} {{y}} {{x}}'},
      {'values': {'a b': '1'}, 'input': '{{a b}}'},
      {'values': {'a': '1'}, 'input': '{{{a}}}'},
      {'values': {'a': '1'}, 'input': '{{}}'},
      {'values': {'a-1': 'v', r'$x': 'w'}, 'input': r'{{a-1}} {{$x}}'},
      {'values': {'base': 'http://h'}, 'input': '{{base}}/{{path}}?q={{base}}'},
      {'values': {'a': r'$1 \1'}, 'input': '{{a}}'},
      {'values': {'ключ': 'значение'}, 'input': '{{ключ}} 😀 {{ключ}}'},
    ];
    final resolver = [
      for (final c in resolverCases)
        () {
          final values = (c['values']! as Map).cast<String, String>();
          final input = c['input']! as String;
          final r = VariableResolver(values).resolve(input);
          return {
            'values': values,
            'input': input,
            'text': r.text,
            'unresolved': r.unresolved.toList(),
            'names': VariableResolver.namesIn(input),
          };
        }(),
    ];

    // ---- Environment.values ---------------------------------------------
    final valuesCases = <List<Map<String, Object?>>>[
      [],
      [
        {'key': 'a', 'value': '1'},
        {'key': ' b ', 'value': '2'},
        {'key': '', 'value': 'x'},
        {'key': 'off', 'value': 'y', 'enabled': false},
        {'key': 'gone', 'value': 'z', 'secret': true, 'missingOnDevice': true},
        {'key': 'dup', 'value': 'first'},
        {'key': 'dup', 'value': 'last'},
        {'key': 'tok', 'value': 's', 'secret': true},
      ],
    ];
    final environmentValues = [
      for (final vars in valuesCases)
        {
          'variables': vars,
          'values': Environment(
            id: 'e',
            projectId: 'p',
            name: 'n',
            variables: [for (final v in vars) variableFrom(v)],
          ).values,
        },
    ];

    // ---- environment service: secrets stay on the device ------------------
    final scenarios = <Map<String, Object?>>[
      {
        'name': 'save keeps secrets on device, placeholder in Supabase',
        'op': 'save',
        'input': [
          {'key': 'url', 'value': 'http://h'},
          {'key': 'token', 'value': 's3cret', 'secret': true},
        ],
      },
      {
        'name': 'save drops blank rows, trims keys, keeps order',
        'op': 'save',
        'input': [
          {'key': '  a ', 'value': '1'},
          {'key': '', 'value': ''},
          {'key': '   ', 'value': ''},
          {'key': 'b', 'value': '2', 'enabled': false},
        ],
      },
      {
        'name': 'a value without a key is rejected',
        'op': 'save',
        'input': [
          {'key': '', 'value': 'x'},
        ],
      },
      {
        'name': 'spaces in a key are rejected',
        'op': 'save',
        'input': [
          {'key': 'a b', 'value': '1'},
        ],
      },
      {
        'name': 'braces in a key are rejected',
        'op': 'save',
        'input': [
          {'key': '{{a}}', 'value': '1'},
        ],
      },
      {
        'name': 'a secret not set on this device stays unset',
        'op': 'save',
        'input': [
          {'key': 'token', 'value': '', 'secret': true, 'missingOnDevice': true},
          {'key': 'other', 'value': 'v', 'secret': true},
        ],
      },
      {
        'name': 'saving no secrets clears the device entry',
        'op': 'save',
        'secrets': {'t': 'old'},
        'input': [
          {'key': 'a', 'value': '1'},
        ],
      },
      {
        'name': 'saving with existing ids keeps them',
        'op': 'save',
        'synced': [
          {'id': 'v1', 'key': 'a', 'value': '1'},
        ],
        'input': [
          {'id': 'v1', 'key': 'a', 'value': '2'},
        ],
      },
      {
        'name': 'list moves plain text secrets to the device and strips Supabase',
        'op': 'list',
        'synced': [
          {'id': 'v1', 'key': 'token', 'value': 'plain', 'secret': true},
          {'id': 'v2', 'key': 'url', 'value': 'http://h'},
        ],
      },
      {
        'name': 'list keeps an existing device secret over plain text',
        'op': 'list',
        'secrets': {'token': 'device'},
        'synced': [
          {'id': 'v1', 'key': 'token', 'value': 'plain', 'secret': true},
        ],
      },
      {
        'name': 'list on another device marks missing secrets',
        'op': 'list',
        'synced': [
          {'id': 'v1', 'key': 'token', 'value': '', 'secret': true},
          {'id': 'v2', 'key': 'key2', 'value': '', 'secret': true},
        ],
        'secrets': {'key2': 'here'},
      },
      {
        'name': 'unreadable device secrets fail visibly',
        'op': 'list',
        'rawSecrets': 'not json',
        'synced': [
          {'id': 'v1', 'key': 'token', 'value': '', 'secret': true},
        ],
      },
      {
        'name': 'environments without secrets load when the store is down',
        'op': 'list',
        'secretFailure': 'Secure storage is unavailable.',
        'synced': [
          {'id': 'v1', 'key': 'a', 'value': '1'},
        ],
      },
      {
        'name': 'secrets with the store down fail',
        'op': 'list',
        'secretFailure': 'Secure storage is unavailable.',
        'synced': [
          {'id': 'v1', 'key': 'token', 'value': '', 'secret': true},
        ],
      },
      {
        'name': 'saving a secret with the store down fails',
        'op': 'save',
        'secretFailure': 'Secure storage is unavailable.',
        'input': [
          {'key': 'token', 'value': 'x', 'secret': true},
        ],
      },
    ];

    final environmentService = <Map<String, Object?>>[];
    for (final s in scenarios) {
      final store = FakeStore(
        environments: [
          Environment(
            id: 'e1',
            projectId: 'p',
            name: 'Dev',
            variables: [
              for (final v in (s['synced'] as List? ?? const []))
                variableFrom((v as Map).cast<String, dynamic>()),
            ],
          ),
        ],
      );
      final secrets = (s['secrets'] as Map?)?.cast<String, String>();
      if (secrets != null) {
        store.secrets[EnvironmentService.secretsKey('e1')] = jsonEncode(secrets);
      }
      if (s['rawSecrets'] != null) {
        store.secrets[EnvironmentService.secretsKey('e1')] =
            s['rawSecrets']! as String;
      }
      if (s['secretFailure'] != null) {
        store.secretFailure = StorageFailure(s['secretFailure']! as String);
      }
      final service = EnvironmentService(
        FakeEnvironmentRepository(store),
        FakeSecretStore(store),
      );
      final result = s['op'] == 'save'
          ? await service.saveVariables('e1', [
              for (final v in (s['input']! as List))
                variableFrom((v as Map).cast<String, dynamic>()),
            ])
          : (await service.list('p')).when(
              success: (list) => Result<Environment>.success(list.single),
              failure: Result<Environment>.failure,
            );
      final failure = result.failureOrNull;
      final rawDevice = store.secrets[EnvironmentService.secretsKey('e1')];
      environmentService.add({
        ...s,
        'result': {
          'ok': failure == null,
          'failure': failure == null
              ? null
              : {'type': failure.runtimeType.toString(), 'message': failure.message},
          'variables': result.valueOrNull == null
              ? null
              : [for (final v in result.valueOrNull!.variables) variableJson(v)],
          'synced': [
            for (final v in store.environments.single.variables) variableJson(v),
          ],
          'device': rawDevice == null
              ? null
              : (() {
                  try {
                    return jsonDecode(rawDevice);
                  } on Object {
                    return rawDevice;
                  }
                })(),
        },
      });
    }

    // ---- sidebar filter ---------------------------------------------------
    Collection col(String id, String name) =>
        Collection(id: id, projectId: 'p', name: name);
    SavedRequest req(String id, String c, String name, String url) =>
        SavedRequest(
          id: id,
          collectionId: c,
          name: name,
          draft: HttpRequestDraft(url: url),
        );
    final cols = [col('c1', 'Users API'), col('c2', 'Billing'), col('c3', 'Empty')];
    final reqs = [
      req('r1', 'c1', 'List users', '{{base}}/users'),
      req('r2', 'c1', 'Create user', '{{base}}/users'),
      req('r3', 'c2', 'Invoice', 'https://pay.example.com/Invoices'),
      req('r4', 'c2', 'Refund', '{{base}}/refund'),
    ];
    final filterCases = <Map<String, Object?>>[
      for (final q in ['', '  ', 'users', 'USERS', 'billing', 'invoices', 'pay.example', 'zzz', 'refund', ' list '])
        {
          'query': q,
          'groups': [
            for (final g in filterSidebar(cols, reqs, q))
              {'collection': g.collection.id, 'requests': [for (final r in g.requests) r.id]},
          ],
        },
    ];

    // ---- collection service ---------------------------------------------------
    final positionCases = <Map<String, Object?>>[];
    for (final positions in [<int>[], [0], [0, 1, 2], [5, 2], [3, 3]]) {
      final store = FakeStore(
        collections: [
          for (var i = 0; i < positions.length; i++)
            Collection(id: 'c$i', projectId: 'p', name: 'n$i', position: positions[i]),
        ],
      );
      final service = CollectionService(FakeCollectionRepository(store));
      final created = await service.create(
        projectId: 'p',
        name: '  New  ',
        existing: store.collections,
      );
      positionCases.add({'positions': positions, 'position': created.valueOrNull!.position, 'name': created.valueOrNull!.name});
    }
    final store = FakeStore();
    final blank = await CollectionService(FakeCollectionRepository(store))
        .create(projectId: 'p', name: ' ', existing: const []);

    final out = {
      'resolver': resolver,
      'environmentValues': environmentValues,
      'environmentService': environmentService,
      'sidebarFilter': filterCases,
      'collectionPositions': positionCases,
      'collectionBlankName': blank.failureOrNull!.message,
    };
    File('migration/fixtures/workspace.json')
      ..createSync(recursive: true)
      ..writeAsStringSync(const JsonEncoder.withIndent('  ').convert(out));
  });
}
