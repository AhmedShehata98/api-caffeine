import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';

class PipelineTemplateBinding {
  const PipelineTemplateBinding(this.start, this.end, this.reference);

  final int start;
  final int end;
  final PipelineReference reference;
}

/// Reads references from override values while leaving literal JSON untouched.
class PipelineBindingExtractor {
  const PipelineBindingExtractor();

  List<PipelineReference> extract(List<Map<String, dynamic>> overrides) {
    final references = <PipelineReference>[];
    for (final override in overrides) {
      if (override['operation'] == 'remove') continue;
      if (!override.containsKey('value')) {
        throw const FormatException('Override value is missing.');
      }
      _collect(override['value'], references);
    }
    return references;
  }

  void _collect(Object? value, List<PipelineReference> references) {
    if (value is List) {
      for (final item in value) {
        _collect(item, references);
      }
    } else if (value is Map<String, dynamic>) {
      switch (value['kind']) {
        case 'literal':
          return;
        case 'template':
          final text = value['text'];
          if (text is! String) throw const FormatException('Invalid template.');
          references.addAll(
            parseTemplate(text).map((binding) => binding.reference),
          );
        case 'reference':
          references.add(parseReference(value));
        default:
          for (final item in value.values) {
            _collect(item, references);
          }
      }
    }
  }

  PipelineReference parseReference(Map<String, dynamic> value) {
    final source = value['source'];
    final path = value['path'];
    if (path is! List || path.any((part) => part is! String && part is! int)) {
      throw const FormatException('Invalid reference path.');
    }
    final String prefix;
    if (source == 'env') {
      prefix = 'env';
    } else if (source == 'step' && value['stepId'] is String) {
      prefix = 'steps[${jsonEncode(value['stepId'])}].response';
    } else {
      throw const FormatException('Invalid reference source.');
    }
    final suffix = path
        .map((part) => part is String ? '[${jsonEncode(part)}]' : '[$part]')
        .join();
    return const PipelineExpressionParser().parse('{{$prefix$suffix}}');
  }

  List<PipelineTemplateBinding> parseTemplate(String text) {
    final references = <PipelineTemplateBinding>[];
    var position = 0;
    while (true) {
      final start = text.indexOf('{{', position);
      if (start < 0) break;
      var end = start + 2;
      var quoted = false;
      var escaped = false;
      while (end < text.length - 1) {
        final character = text[end];
        if (escaped) {
          escaped = false;
        } else if (quoted && character == r'\') {
          escaped = true;
        } else if (character == '"') {
          quoted = !quoted;
        } else if (!quoted && text.startsWith('}}', end)) {
          break;
        }
        end++;
      }
      if (end >= text.length - 1) {
        throw const FormatException('Unclosed template reference.');
      }
      final expression = text.substring(start + 2, end).trim();
      final isPipelineReference =
          expression.startsWith('env.') ||
          expression.startsWith('env[') ||
          expression.startsWith('steps.') ||
          expression.startsWith('steps[');
      final reference =
          !isPipelineReference && RegExp(r'^[^\s{}]+$').hasMatch(expression)
          ? PipelineReference.environment(expression)
          : const PipelineExpressionParser().parse('{{$expression}}');
      references.add(PipelineTemplateBinding(start, end + 2, reference));
      position = end + 2;
    }
    return references;
  }
}
