import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';

void main() {
  const redactor = PipelineResponseRedactor();

  test('tracks detected response sensitivity for downstream bindings', () {
    PipelineResponsePreview preview(
      String body, {
      Set<String> secrets = const {},
      bool validUtf8 = true,
    }) => redactor.redact(
      body: body,
      validUtf8: validUtf8,
      sensitive: false,
      sensitivePaths: const [],
      secretValues: secrets,
      maxBytes: 1024,
    );
    expect(preview('{"count":7}').containsSensitiveData, isFalse);
    expect(preview('{"token":"private"}').containsSensitiveData, isTrue);
    expect(
      preview(
        '{"copy":"known-value"}',
        secrets: {'known-value'},
      ).containsSensitiveData,
      isTrue,
    );
    final escaped = jsonEncode({'copy': 'a"b'});
    expect(preview(escaped, secrets: {'a"b'}).containsSensitiveData, isTrue);
    expect(preview(escaped, secrets: {'a"b'}).text, isNot(contains(r'a\"b')));
    expect(
      preview(
        jsonEncode({'token': 'a"b'}),
        secrets: {'a"b'},
      ).containsSensitiveData,
      isTrue,
    );
    expect(preview('unclassified text').containsSensitiveData, isTrue);
    expect(preview('invalid', validUtf8: false).containsSensitiveData, isTrue);
  });

  test('redacts failed assertion expectations using response and environment secrets', () {
    final assertions = <Map<String, dynamic>>[
      {
        'id': 'safe',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.count',
        'expected': 42,
      },
      {
        'id': 'marked',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.custom',
        'expected': 'another',
      },
      {
        'id': 'copy',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.copy',
        'expected': 'prefix private-value',
      },
      {
        'id': 'env',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.safe',
        'expected': 'env-secret',
      },
      {
        'id': 'header',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.header',
        'expected': 'header-secret',
      },
      {
        'id': 'sensitive-name',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.password',
        'expected': 'other',
      },
      {
        'id': 'complex',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.obj',
        'expected': {'secret': 'x'},
      },
      {
        'id': 'array',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.items',
        'expected': [
          1,
          {'password': 'hidden'},
        ],
      },
      {
        'id': 'oversize',
        'source': 'body',
        'operator': 'equals',
        'path': r'$.large',
        'expected': List.filled(129, 1),
      },
    ];
    final safe = redactor.redactExpectedValues(
      body: '{"custom":"private-value","count":7}',
      validUtf8: true,
      sensitive: false,
      sensitivePaths: const [
        ['body', 'custom'],
        ['headers', 'x-private'],
      ],
      secretValues: {'env-secret'},
      headers: const {
        'X-Private': ['header-secret'],
      },
      assertions: assertions,
    );
    expect(safe['safe'], '42');
    expect(safe['marked'], '"[redacted]"');
    expect(safe['copy'], '"prefix [redacted]"');
    expect(safe['env'], '"[redacted]"');
    expect(safe['header'], '"[redacted]"');
    expect(safe['sensitive-name'], '"[redacted]"');
    expect(safe['complex'], '{"secret":"[redacted]"}');
    expect(safe['array'], '[1,{"password":"[redacted]"}]');
    expect(safe.containsKey('oversize'), isFalse);
    expect(
      redactor.redactExpectedValues(
        body: 'invalid',
        validUtf8: true,
        sensitive: false,
        sensitivePaths: [],
        secretValues: {},
        headers: {},
        assertions: assertions,
      ),
      isEmpty,
    );
    expect(
      redactor.redactExpectedValues(
        body: '{}',
        validUtf8: true,
        sensitive: true,
        sensitivePaths: [],
        secretValues: {},
        headers: {},
        assertions: assertions,
      ),
      isEmpty,
    );
  });

  test('masks marked values, repeated secrets, and sensitive keys', () {
    final preview = redactor.redact(
      body: '{"custom":"key-123","echo":"prefix key-123","token":"opaque","safe":7}',
      validUtf8: true,
      sensitive: false,
      sensitivePaths: const [
        ['body', 'custom'],
      ],
      secretValues: {},
      maxBytes: 1024,
    );
    expect(preview.text, isNot(contains('key-123')));
    expect(preview.text, isNot(contains('opaque')));
    expect(jsonDecode(preview.text), {
      'custom': '[redacted]',
      'echo': 'prefix [redacted]',
      'token': '[redacted]',
      'safe': 7,
    });
    expect(preview.truncated, isFalse);
  });

  test('sensitive inputs and unparseable marked bodies fail closed', () {
    for (final preview in [
      redactor.redact(
        body: 'secret',
        validUtf8: true,
        sensitive: true,
        sensitivePaths: [],
        secretValues: {},
        maxBytes: 1024,
      ),
      redactor.redact(
        body: 'secret',
        validUtf8: true,
        sensitive: false,
        sensitivePaths: const [
          ['body', 'token'],
        ],
        secretValues: {},
        maxBytes: 1024,
      ),
    ]) {
      expect(preview.text, '[redacted]');
    }
  });

  test('bounds previews by UTF-8 bytes without splitting characters', () {
    final preview = redactor.redact(
      body: 'ééé',
      validUtf8: true,
      sensitive: false,
      sensitivePaths: [],
      secretValues: {},
      maxBytes: 3,
    );
    expect(preview.text, 'é');
    expect(utf8.encode(preview.text).length, lessThanOrEqualTo(3));
    expect(preview.truncated, isTrue);
  });

  test('redacts response header secrets echoed in the body', () {
    final preview = redactor.redact(
      body: '{"message":"secret-header-value"}',
      validUtf8: true,
      sensitive: false,
      sensitivePaths: const [
        ['headers', 'X-Session'],
      ],
      secretValues: {},
      maxBytes: 1024,
      headers: const {
        'x-session': ['secret-header-value'],
      },
    );
    expect(preview.text, isNot(contains('secret-header-value')));
  });
}
