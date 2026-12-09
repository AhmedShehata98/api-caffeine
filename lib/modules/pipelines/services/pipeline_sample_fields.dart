import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_bounded_json.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';

class PipelineSampleField {
  const PipelineSampleField(this.path, this.type);
  final String path;
  final String type;
}

/// Extracts paths only from a complete, already redacted session preview.
List<PipelineSampleField> pipelineSampleFields(
  PipelineResponsePreview? preview,
) {
  if (preview == null ||
      preview.truncated ||
      !pipelineJsonWithinBounds(preview.text)) {
    return const [];
  }
  final Object? sample;
  try {
    sample = jsonDecode(preview.text);
  } on FormatException {
    return const [];
  }
  final fields = <PipelineSampleField>[];
  void visit(Object? value, String path, int depth) {
    if (depth > 12 || fields.length >= 100) return;
    void add(Object? child, String childPath) {
      if (fields.length >= 100) return;
      try {
        const PipelineExpressionParser().parse(
          '{{steps._.response.body$childPath}}',
        );
      } on FormatException {
        return;
      }
      final type = switch (child) {
        '[redacted]' => 'masked',
        null => 'null',
        bool() => 'boolean',
        num() => 'number',
        String() => 'string',
        List() => 'array',
        Map() => 'object',
        _ => 'unknown',
      };
      fields.add(PipelineSampleField(childPath, type));
      visit(child, childPath, depth + 1);
    }

    if (value is Map) {
      for (final entry in value.entries) {
        if (fields.length >= 100) break;
        if (entry.key is String &&
            !(entry.key as String).contains('[redacted]')) {
          add(entry.value, '$path[${jsonEncode(entry.key)}]');
        }
      }
    } else if (value is List) {
      for (
        var index = 0;
        index < value.length && fields.length < 100;
        index++
      ) {
        add(value[index], '$path[$index]');
      }
    }
  }

  visit(sample, '', 0);
  return fields;
}
