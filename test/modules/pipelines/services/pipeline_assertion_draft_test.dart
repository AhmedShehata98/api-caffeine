import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_draft.dart';

void main() {
  const draft = PipelineAssertionDraft();

  test('validates status values and ordered ranges', () {
    expect(
      draft
          .build(
            id: 'a',
            source: 'status',
            operator: 'equals',
            enabled: true,
            expected: '204',
          )
          .valueOrNull?['expected'],
      204,
    );
    expect(
      draft
          .build(
            id: 'a',
            source: 'status',
            operator: 'in_range',
            enabled: false,
            expected: '400',
            maximum: '300',
          )
          .failureOrNull,
      isNotNull,
    );
    expect(
      draft
          .build(
            id: 'a',
            source: 'status',
            operator: 'equals',
            enabled: true,
            expected: '99',
          )
          .failureOrNull,
      isNotNull,
    );
  });

  test('preserves typed JSON values and validates paths', () {
    final result = draft.build(
      id: 'a',
      source: 'body',
      operator: 'equals',
      enabled: true,
      path: r'$.value',
      expected: '{"kind":"literal","value":null}',
    );
    expect(result.valueOrNull?['expected'], {'kind': 'literal', 'value': null});
    expect(
      draft
          .build(
            id: 'a',
            source: 'body',
            operator: 'equals',
            enabled: true,
            path: r'$.value',
            expected: 'null',
          )
          .valueOrNull!
          .containsKey('expected'),
      isTrue,
    );
    expect(
      draft
          .build(
            id: 'a',
            source: 'body',
            operator: 'exists',
            enabled: true,
            path: 'invalid',
          )
          .failureOrNull,
      isNotNull,
    );
    expect(
      draft
          .build(
            id: 'a',
            source: 'body',
            operator: 'equals',
            enabled: true,
            path: r'$.value',
            expected: '{',
          )
          .failureOrNull,
      isNotNull,
    );
  });

  test('rejects recognized credentials but allows existence checks', () {
    expect(
      draft
          .build(
            id: 'a',
            source: 'body',
            operator: 'equals',
            enabled: true,
            path: r'$.token',
            expected: '"secret"',
          )
          .failureOrNull,
      isNotNull,
    );
    expect(
      draft
          .build(
            id: 'a',
            source: 'body',
            operator: 'equals',
            enabled: true,
            path: r'$',
            expected: '{"password":"secret"}',
          )
          .failureOrNull,
      isNotNull,
    );
    expect(
      draft
          .build(
            id: 'a',
            source: 'body',
            operator: 'exists',
            enabled: true,
            path: r'$.token',
          )
          .valueOrNull,
      isNotNull,
    );
  });
}
