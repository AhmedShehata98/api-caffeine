import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_editable_bindings.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('maps escaped JSON string offsets without rewriting surrounding text', () {
    const text =
        r'{"{{key}}":"\u263a\n {{env[\"a.b\"]}} / {{steps.s.response.body[\"a\\\"b\"]}}","literal":"safe"}';
    final bindings = editablePipelineBindings(text, json: true).toList();
    expect(bindings, hasLength(2));
    expect(bindings.first.reference.environmentKey, 'a.b');
    expect(bindings.last.reference.path, ['a"b']);
    expect(
      text.substring(bindings.first.start, bindings.first.end),
      r'{{env[\"a.b\"]}}',
    );
    final cleared = text.replaceRange(
      bindings.last.start,
      bindings.last.end,
      '',
    );
    expect(jsonDecode(cleared)['{{key}}'], '☺\n {{env["a.b"]}} / ');
  });

  test('ignores incomplete strings and keeps complete siblings', () {
    const text = r'["{{env.unfinished","{{env.good}}","{{unfinished';
    final bindings = editablePipelineBindings(text, json: true);
    expect(bindings.single.reference.environmentKey, 'good');
    expect(editablePipelineBindings('{{env.', json: false), isEmpty);
  });

  test(
    'keeps repeated references distinct and ignores braces in quoted keys',
    () {
      const text = 'prefix {{env["a}}b"]}} then {{env["a}}b"]}}!';
      final second = editablePipelineBindings(text, json: false).last;
      expect(
        text.replaceRange(second.start, second.end, ''),
        'prefix {{env["a}}b"]}} then !',
      );
    },
  );
}
