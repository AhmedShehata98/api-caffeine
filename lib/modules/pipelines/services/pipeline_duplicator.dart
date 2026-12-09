import 'dart:convert';
import 'dart:math';

import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';

/// Copies a definition and rewrites references to its new step IDs.
class PipelineDuplicator {
  PipelineDuplicator() : _random = Random.secure();
  final Random _random;

  Map<String, dynamic> duplicate(Pipeline pipeline) {
    final definition = PipelineDefinition.fromPipeline(pipeline);
    final ids = <String, String>{};
    for (final step in definition.steps) {
      if (ids.containsKey(step.id)) {
        throw const FormatException('Duplicate step ID.');
      }
      ids[step.id] = newStepId();
    }
    final copy =
        jsonDecode(jsonEncode(pipeline.definition)) as Map<String, dynamic>;
    for (final step in (copy['steps'] as List).cast<Map<String, dynamic>>()) {
      step['id'] = ids[step['id']]!;
      final overrides = step['overrides'];
      if (overrides is List) {
        for (final override in overrides) {
          if (override is Map<String, dynamic> &&
              override.containsKey('value')) {
            override['value'] = _rewrite(override['value'], ids);
          }
        }
      }
    }
    return copy;
  }

  Map<String, dynamic> duplicateStep(Pipeline pipeline, String stepId) {
    final definition = PipelineDefinition.fromPipeline(pipeline);
    if (definition.steps.map((step) => step.id).toSet().length !=
        definition.steps.length) {
      throw const FormatException('Duplicate step ID.');
    }
    final copy =
        jsonDecode(jsonEncode(pipeline.definition)) as Map<String, dynamic>;
    final steps = (copy['steps'] as List).cast<Map<String, dynamic>>();
    final index = steps.indexWhere((step) => step['id'] == stepId);
    if (index < 0) throw const FormatException('Step not found.');
    final duplicate =
        jsonDecode(jsonEncode(steps[index])) as Map<String, dynamic>;
    duplicate['id'] = newStepId();
    duplicate['name'] = nextCopyName(
      steps[index]['name'] as String,
      definition.steps.map((step) => step.name),
    );
    steps.insert(index + 1, duplicate);
    return copy;
  }

  String newStepId() =>
      's_${base64Url.encode(List.generate(16, (_) => _random.nextInt(256))).replaceAll('=', '')}';

  Object? _rewrite(Object? value, Map<String, String> ids) {
    if (value is List) return [for (final item in value) _rewrite(item, ids)];
    if (value is! Map<String, dynamic>) return value;
    if (value['kind'] == 'literal') return value;
    if (value['kind'] == 'reference') {
      final reference = const PipelineBindingExtractor().parseReference(value);
      final id = reference.stepId;
      return id != null && ids.containsKey(id)
          ? {...value, 'stepId': ids[id]}
          : value;
    }
    if (value['kind'] == 'template') {
      final text = value['text'];
      if (text is! String) throw const FormatException('Invalid template.');
      return {...value, 'text': _rewriteTemplate(text, ids)};
    }
    return {
      for (final entry in value.entries) entry.key: _rewrite(entry.value, ids),
    };
  }

  String _rewriteTemplate(String text, Map<String, String> ids) {
    final result = StringBuffer();
    var previous = 0;
    for (final binding in const PipelineBindingExtractor().parseTemplate(
      text,
    )) {
      result.write(text.substring(previous, binding.start));
      final id = binding.reference.stepId;
      result.write(
        id != null && ids.containsKey(id)
            ? _expression(binding.reference, ids[id]!)
            : text.substring(binding.start, binding.end),
      );
      previous = binding.end;
    }
    return result.toString() + text.substring(previous);
  }

  String _expression(PipelineReference reference, String id) {
    final path = [reference.responseField!, ...reference.path]
        .map((part) => part is String ? '[${jsonEncode(part)}]' : '[$part]')
        .join();
    return '{{steps[${jsonEncode(id)}].response$path}}';
  }
}
