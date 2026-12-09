import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_bounded_json.dart';

/// Selectable paths explicitly described by a saved JSON schema.
class PipelineSchemaField {
  const PipelineSchemaField(this.path, this.type);
  final String path;
  final String type;
}

List<PipelineSchemaField> pipelineSchemaFields(String source) {
  if (!pipelineJsonWithinBounds(source)) return const [];
  Object? schema;
  try {
    schema = jsonDecode(source);
  } on FormatException {
    return const [];
  }
  final fields = <PipelineSchemaField>[];
  void visit(Object? node, String path, int level) {
    if (node is! Map || level > 12 || fields.length >= 100) return;
    final properties = node['properties'];
    if (properties is Map) {
      for (final entry in properties.entries) {
        if (entry.key is! String || entry.value is! Map) continue;
        if (fields.length >= 100) break;
        final fieldPath = '$path[${jsonEncode(entry.key)}]';
        try {
          const PipelineExpressionParser().parse(
            '{{steps._.response.body$fieldPath}}',
          );
        } on FormatException {
          continue;
        }
        final definition = entry.value as Map;
        final type = definition['type'];
        fields.add(
          PipelineSchemaField(fieldPath, type is String ? type : 'unknown'),
        );
        visit(definition, fieldPath, level + 1);
      }
    }
    final items = node['items'];
    if (items is Map) visit(items, '$path[0]', level + 1);
  }

  visit(schema, '', 0);
  return fields;
}
