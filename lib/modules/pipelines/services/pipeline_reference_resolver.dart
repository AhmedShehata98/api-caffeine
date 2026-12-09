import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';

/// Resolves a parsed reference without converting its JSON value to text.
class PipelineReferenceResolver {
  const PipelineReferenceResolver();

  ({bool found, Object? value}) resolve(
    PipelineReference reference, {
    required Map<String, String> environment,
    required Map<String, Map<String, Object?>> responses,
  }) {
    final key = reference.environmentKey;
    if (key != null) {
      return (found: environment.containsKey(key), value: environment[key]);
    }
    final response = responses[reference.stepId];
    final field = reference.responseField;
    if (response == null || field == null || !response.containsKey(field)) {
      return (found: false, value: null);
    }
    Object? value = response[field];
    for (var index = 0; index < reference.path.length; index++) {
      final component = reference.path[index];
      if (field == 'headers' &&
          index == 0 &&
          value is Map &&
          component is String) {
        final name = value.keys
            .whereType<String>()
            .where((key) => key.toLowerCase() == component.toLowerCase())
            .firstOrNull;
        if (name == null) return (found: false, value: null);
        value = value[name];
        continue;
      }
      if (value is Map && component is String && value.containsKey(component)) {
        value = value[component];
      } else if (value is List &&
          component is int &&
          component >= 0 &&
          component < value.length) {
        value = value[component];
      } else {
        return (found: false, value: null);
      }
    }
    return (found: true, value: value);
  }
}
