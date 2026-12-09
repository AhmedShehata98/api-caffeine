import 'dart:convert';

import 'package:flutter/services.dart';

TextEditingValue insertPipelineVariable(
  TextEditingValue current,
  String expression, {
  bool jsonValue = false,
}) {
  final text = current.text;
  final selection = current.selection;
  final start = selection.isValid ? selection.start : text.length;
  final end = selection.isValid ? selection.end : text.length;
  var inserted = expression;
  if (jsonValue) {
    final encoded = jsonEncode(expression);
    inserted = _insideJsonString(text, start)
        ? encoded.substring(1, encoded.length - 1)
        : encoded;
  }
  return TextEditingValue(
    text: text.replaceRange(start, end, inserted),
    selection: TextSelection.collapsed(offset: start + inserted.length),
  );
}

bool _insideJsonString(String text, int end) {
  var quoted = false;
  var escaped = false;
  for (var index = 0; index < end; index++) {
    final character = text[index];
    if (escaped) {
      escaped = false;
    } else if (quoted && character == r'\') {
      escaped = true;
    } else if (character == '"') {
      quoted = !quoted;
    }
  }
  return quoted;
}
