import 'dart:convert';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineBodyOverride {
  const PipelineBodyOverride();
  static const maxBytes = 1024 * 1024;
  static const maxDepth = 64;

  Result<Map<String, dynamic>> json(
    String text, {
    required bool interpretBindings,
  }) {
    if (utf8.encode(text).length > maxBytes) {
      return const Result.failure(
        ValidationFailure('Body override exceeds 1 MiB.'),
      );
    }
    try {
      _checkJsonDepth(text);
      final decoded = jsonDecode(text);
      _checkSecrets(decoded, interpretBindings: interpretBindings);
      final value = interpretBindings
          ? _compile(decoded, 0)
          : {'kind': 'literal', 'value': decoded};
      return Result.success(_set(value, 'json'));
    } on FormatException catch (error) {
      return Result.failure(
        ValidationFailure(
          error.message == 'secret'
              ? 'Use a variable reference for sensitive JSON fields.'
              : 'Invalid JSON or variable expression.',
        ),
      );
    }
  }

  void _checkJsonDepth(String text) {
    var depth = 0;
    var quoted = false;
    var escaped = false;
    for (var index = 0; index < text.length; index++) {
      final character = text[index];
      if (escaped) {
        escaped = false;
      } else if (quoted && character == r'\') {
        escaped = true;
      } else if (character == '"') {
        quoted = !quoted;
      } else if (!quoted && (character == '[' || character == '{')) {
        if (++depth > maxDepth) throw const FormatException('depth');
      } else if (!quoted && (character == ']' || character == '}')) {
        depth--;
      }
    }
  }

  Result<Map<String, dynamic>> raw(String text) {
    if (utf8.encode(text).length > maxBytes) {
      return const Result.failure(
        ValidationFailure('Body override exceeds 1 MiB.'),
      );
    }
    try {
      const PipelineBindingExtractor().parseTemplate(text);
      return Result.success(_set({'kind': 'template', 'text': text}, 'raw'));
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Invalid variable expression.'),
      );
    }
  }

  Map<String, dynamic> suppress() => {
    'target': {'kind': 'body'},
    'operation': 'remove',
  };

  Map<String, dynamic> _set(Object? value, String format) => {
    'target': {'kind': 'body'},
    'operation': 'set',
    'bodyFormat': format,
    'value': value,
  };

  ({String text, bool interpretBindings})? editable(
    Map<String, dynamic> override,
    BodyType type,
  ) {
    if (override['operation'] != 'set') return null;
    final value = override['value'];
    final format = type == BodyType.json ? 'json' : 'raw';
    if (override['bodyFormat'] != format) return null;
    if (format == 'raw') {
      if (value is! Map ||
          value['kind'] != 'template' ||
          value['text'] is! String) {
        return null;
      }
      return (text: value['text'] as String, interpretBindings: true);
    }
    try {
      final literal = value is Map && value['kind'] == 'literal';
      final decoded = literal ? value['value'] : _decode(value, 0);
      final text = const JsonEncoder.withIndent('  ').convert(decoded);
      final compiled = json(text, interpretBindings: !literal).valueOrNull;
      if (compiled == null || !_sameJson(compiled['value'], value)) return null;
      return (text: text, interpretBindings: !literal);
    } on FormatException {
      return null;
    } on JsonUnsupportedObjectError {
      return null;
    }
  }

  bool _sameJson(Object? left, Object? right) {
    if (left is List && right is List) {
      if (left.length != right.length) return false;
      for (var index = 0; index < left.length; index++) {
        if (!_sameJson(left[index], right[index])) return false;
      }
      return true;
    }
    if (left is Map && right is Map) {
      return left.length == right.length &&
          left.keys.every(
            (key) => right.containsKey(key) && _sameJson(left[key], right[key]),
          );
    }
    return left == right;
  }

  Object? _decode(Object? value, int depth) {
    if (depth > maxDepth) throw const FormatException('depth');
    if (value is List) {
      return [for (final item in value) _decode(item, depth + 1)];
    }
    if (value is! Map<String, dynamic>) return value;
    if (value['kind'] == 'literal' && value.containsKey('value')) {
      return value['value'];
    }
    if (value['kind'] == 'template' && value['text'] is String) {
      return value['text'];
    }
    if (value['kind'] == 'reference') {
      final reference = const PipelineBindingExtractor().parseReference(value);
      if (reference.environmentKey case final key?) {
        return '{{env[${jsonEncode(key)}]}}';
      }
      final suffix = [reference.responseField!, ...reference.path]
          .map((part) => part is String ? '[${jsonEncode(part)}]' : '[$part]')
          .join();
      return '{{steps[${jsonEncode(reference.stepId)}].response$suffix}}';
    }
    return {
      for (final entry in value.entries)
        entry.key: _decode(entry.value, depth + 1),
    };
  }

  Object? _compile(Object? value, int depth) {
    if (depth > maxDepth) throw const FormatException('depth');
    if (value is String) {
      final bindings = const PipelineBindingExtractor().parseTemplate(value);
      if (bindings.isEmpty) return {'kind': 'literal', 'value': value};
      if (bindings.length == 1 &&
          bindings.single.start == 0 &&
          bindings.single.end == value.length) {
        return _reference(bindings.single.reference);
      }
      return {'kind': 'template', 'text': value};
    }
    if (value is List) {
      return [for (final item in value) _compile(item, depth + 1)];
    }
    if (value is Map<String, dynamic>) {
      return {
        for (final entry in value.entries)
          entry.key: _compile(entry.value, depth + 1),
      };
    }
    return value;
  }

  Map<String, dynamic> _reference(PipelineReference reference) {
    if (reference.environmentKey case final key?) {
      return {
        'kind': 'reference',
        'source': 'env',
        'path': [key],
      };
    }
    return {
      'kind': 'reference',
      'source': 'step',
      'stepId': reference.stepId,
      'path': [reference.responseField, ...reference.path],
    };
  }

  void _checkSecrets(Object? input, {required bool interpretBindings}) {
    final pending = <(Object?, int)>[(input, 0)];
    while (pending.isNotEmpty) {
      final (node, depth) = pending.removeLast();
      if (depth > maxDepth) throw const FormatException('depth');
      if (node is Map<String, dynamic>) {
        for (final entry in node.entries) {
          if (isSensitivePipelineQuery(entry.key) &&
              !_safeSecret(entry.value, interpretBindings)) {
            throw const FormatException('secret');
          }
          pending.add((entry.value, depth + 1));
        }
      } else if (node is List) {
        for (final value in node) {
          pending.add((value, depth + 1));
        }
      }
    }
  }

  bool _safeSecret(Object? value, bool interpretBindings) {
    if (value == null || value == '') return true;
    if (!interpretBindings || value is! String) return false;
    final bindings = const PipelineBindingExtractor().parseTemplate(value);
    return bindings.length == 1 &&
        bindings.single.start == 0 &&
        bindings.single.end == value.length;
  }
}
