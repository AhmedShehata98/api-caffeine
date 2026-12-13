import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';

/// Offsets are in the editor's source text, including JSON escapes.
Iterable<PipelineTemplateBinding> editablePipelineBindings(
  String text, {
  required bool json,
}) sync* {
  if (!text.contains('{{')) return;
  const extractor = PipelineBindingExtractor();
  if (!json) {
    try {
      yield* extractor.parseTemplate(text);
    } on FormatException {
      // The user may still be typing. Save validation reports malformed input.
      return;
    }
    return;
  }

  for (final match in _stringToken.allMatches(text)) {
    final token = match[0]!;
    if (!token.contains('{{') ||
        _keySeparator.matchAsPrefix(text, match.end) != null) {
      continue;
    }
    try {
      final decoded = jsonDecode(token) as String;
      final bindings = extractor.parseTemplate(decoded);
      var source = match.start + 1;
      var offset = 0;
      // Move forward once, mapping decoded UTF-16 offsets back into the draft.
      int locate(int target) {
        while (offset < target) {
          if (text[source] == r'\') {
            source += text[source + 1] == 'u' ? 6 : 2;
          } else {
            source++;
          }
          offset++;
        }
        return source;
      }

      for (final binding in bindings) {
        yield PipelineTemplateBinding(
          locate(binding.start),
          locate(binding.end),
          binding.reference,
        );
      }
    } on FormatException {
      // Ignore unfinished strings without losing other editable fields.
      continue;
    }
  }
}

final _stringToken = RegExp(r'"(?:[^"\\]|\\.)*"');
final _keySeparator = RegExp(r'\s*:');
