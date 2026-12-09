import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sensitive_paths.dart';

void main() {
  const parser = PipelineSensitivePaths();
  test('parses paths and round trips quoted keys and array indexes', () {
    const paths = <List<Object>>[
      ['body', 'data', 0, 'account id'],
      ['headers', 'X-Private', 0],
      ['text'],
      ['status'],
    ];
    expect(parser.parse(parser.format(paths)).valueOrNull, paths);
    expect(
      parser.parse('body.data[0].id\nheaders["X-Private"]\n').valueOrNull,
      [
        ['body', 'data', 0, 'id'],
        ['headers', 'X-Private'],
      ],
    );
  });
  test('rejects invalid and duplicate paths instead of dropping them', () {
    for (final input in [
      'body.foo\nbody.foo',
      'unknown',
      'headers[0]',
      'headers.name.deep',
      'body[-1]',
      'status.code',
    ]) {
      expect(parser.parse(input).failureOrNull, isNotNull, reason: input);
    }
    expect(parser.parse('').valueOrNull, isEmpty);
  });
}
