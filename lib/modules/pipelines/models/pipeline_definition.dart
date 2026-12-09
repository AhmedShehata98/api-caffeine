import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';

/// Versioned, ordered pipeline steps as stored in a pipeline row.
class PipelineDefinition {
  PipelineDefinition(List<PipelineStep> steps)
    : steps = List.unmodifiable(steps);

  final List<PipelineStep> steps;

  factory PipelineDefinition.fromPipeline(Pipeline pipeline) {
    if (pipeline.formatVersion != 1) {
      throw const FormatException('Unsupported pipeline format.');
    }
    final steps = pipeline.definition['steps'];
    if (steps is! List) throw const FormatException('Invalid pipeline steps.');
    return PipelineDefinition([
      for (final step in steps)
        if (step is Map<String, dynamic>)
          PipelineStep.fromJson(step)
        else
          throw const FormatException('Invalid pipeline step.'),
    ]);
  }

  Map<String, dynamic> toJson() => {
    'steps': [for (final step in steps) step.toJson()],
  };
}

class PipelineStep {
  PipelineStep({
    required this.id,
    required this.name,
    required this.requestId,
    this.enabled = true,
    this.timeoutMs,
    List<Map<String, dynamic>> overrides = const [],
    List<Map<String, dynamic>> assertions = const [],
    List<List<Object>> sensitivePaths = const [],
  }) : overrides = List.unmodifiable(
         overrides.map(Map<String, dynamic>.unmodifiable),
       ),
       assertions = List.unmodifiable(
         assertions.map(Map<String, dynamic>.unmodifiable),
       ),
       sensitivePaths = List.unmodifiable(
         sensitivePaths.map(List<Object>.unmodifiable),
       );

  final String id;
  final String name;
  final String requestId;
  final bool enabled;
  final int? timeoutMs;
  final List<Map<String, dynamic>> overrides;
  final List<Map<String, dynamic>> assertions;
  final List<List<Object>> sensitivePaths;

  factory PipelineStep.fromJson(Map<String, dynamic> json) {
    final id = json['id'];
    final name = json['name'];
    final requestId = json['requestId'];
    final enabled = json['enabled'];
    final timeout = json['timeoutMs'];
    if (id is! String ||
        id.isEmpty ||
        name is! String ||
        name.trim().isEmpty ||
        requestId is! String ||
        requestId.isEmpty ||
        (enabled != null && enabled is! bool) ||
        (timeout != null && timeout is! int) ||
        json['kind'] != 'http_request') {
      throw const FormatException('Invalid pipeline step.');
    }
    return PipelineStep(
      id: id,
      name: name,
      requestId: requestId,
      enabled: enabled as bool? ?? true,
      timeoutMs: timeout as int?,
      overrides: _maps(json['overrides']),
      assertions: _maps(json['assertions']),
      sensitivePaths: _paths(json['sensitivePaths']),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'requestId': requestId,
    'kind': 'http_request',
    'enabled': enabled,
    'overrides': overrides,
    'assertions': assertions,
    if (sensitivePaths.isNotEmpty) 'sensitivePaths': sensitivePaths,
    if (timeoutMs != null) 'timeoutMs': timeoutMs,
  };

  static List<Map<String, dynamic>> _maps(Object? value) {
    if (value == null) return [];
    if (value is! List || value.any((item) => item is! Map<String, dynamic>)) {
      throw const FormatException('Invalid step configuration.');
    }
    return value.cast<Map<String, dynamic>>();
  }

  static List<List<Object>> _paths(Object? value) {
    if (value == null) return [];
    if (value is! List) throw const FormatException('Invalid sensitive paths.');
    final paths = <List<Object>>[];
    for (final path in value) {
      if (path is! List ||
          path.isEmpty ||
          !{'body', 'headers', 'text', 'status'}.contains(path.first) ||
          path.any((part) => part is! String && (part is! int || part < 0))) {
        throw const FormatException('Invalid sensitive path.');
      }
      paths.add(path.cast<Object>());
    }
    return paths;
  }
}
