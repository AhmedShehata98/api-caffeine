import 'dart:convert';

String pipelineResponseExpression(
  String stepId,
  String field, [
  String suffix = '',
]) => '{{steps[${jsonEncode(stepId)}].response.$field$suffix}}';

/// A reference to an environment value or an earlier step response.
class PipelineReference {
  const PipelineReference.environment(this.environmentKey)
    : stepId = null,
      responseField = null,
      path = const [];

  PipelineReference.step(this.stepId, this.responseField, List<Object> path)
    : environmentKey = null,
      path = List.unmodifiable(path);

  final String? environmentKey;
  final String? stepId;
  final String? responseField;
  final List<Object> path;
}

/// Parses the restricted pipeline reference syntax without evaluating code.
class PipelineExpressionParser {
  const PipelineExpressionParser();

  PipelineReference parse(String expression) {
    final input = expression.trim();
    if (!input.startsWith('{{') || !input.endsWith('}}')) {
      throw const FormatException('A reference must be enclosed in {{ and }}.');
    }
    final scanner = _PathScanner(input.substring(2, input.length - 2).trim());
    final parts = scanner.read();
    if (parts.length == 2 && parts.first == 'env' && parts[1] is String) {
      return PipelineReference.environment(parts[1] as String);
    }
    if (parts.length < 4 ||
        parts[0] != 'steps' ||
        parts[1] is! String ||
        parts[2] != 'response' ||
        parts[3] is! String) {
      throw const FormatException('Invalid pipeline reference.');
    }
    final field = parts[3] as String;
    if (!{'status', 'headers', 'body', 'text'}.contains(field) ||
        ((field == 'status' || field == 'text') && parts.length > 4)) {
      throw const FormatException('Invalid response field.');
    }
    return PipelineReference.step(parts[1] as String, field, parts.sublist(4));
  }
}

class _PathScanner {
  _PathScanner(this.source);

  final String source;
  int position = 0;
  static final _identifier = RegExp(r'[A-Za-z0-9_-]');
  static final _digits = RegExp(r'[0-9]');
  static const _forbidden = {'__proto__', 'prototype', 'constructor'};

  List<Object> read() {
    final parts = <Object>[_name()];
    while (position < source.length) {
      final character = source[position++];
      if (character == '.') {
        parts.add(_name());
      } else if (character == '[') {
        parts.add(_bracket());
      } else {
        throw const FormatException('Invalid reference path.');
      }
    }
    return parts;
  }

  String _name() {
    final start = position;
    while (position < source.length && _identifier.hasMatch(source[position])) {
      position++;
    }
    if (start == position) throw const FormatException('Expected a name.');
    return _checkName(source.substring(start, position));
  }

  Object _bracket() {
    if (position >= source.length) {
      throw const FormatException('Unclosed bracket.');
    }
    Object value;
    if (source[position] == '"') {
      final start = position++;
      var escaped = false;
      var closed = false;
      while (position < source.length) {
        final character = source[position++];
        if (escaped) {
          escaped = false;
        } else if (character == r'\') {
          escaped = true;
        } else if (character == '"') {
          closed = true;
          break;
        }
      }
      if (!closed) throw const FormatException('Unclosed key.');
      value = _checkName(
        jsonDecode(source.substring(start, position)) as String,
      );
    } else {
      final start = position;
      while (position < source.length && _digits.hasMatch(source[position])) {
        position++;
      }
      final number = source.substring(start, position);
      if (number.isEmpty) {
        throw const FormatException('Expected an array index.');
      }
      value = int.parse(number);
    }
    if (position >= source.length || source[position++] != ']') {
      throw const FormatException('Unclosed bracket.');
    }
    return value;
  }

  String _checkName(String name) {
    if (name.isEmpty || _forbidden.contains(name)) {
      throw const FormatException('Invalid reference key.');
    }
    return name;
  }
}
