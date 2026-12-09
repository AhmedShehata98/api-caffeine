import 'dart:convert';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_keyed_override_kind.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_duplicator.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_sensitive_paths.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Produces edited definitions without changing the committed pipeline.
class PipelineStepEditor {
  PipelineStepEditor() : _ids = PipelineDuplicator();
  final PipelineDuplicator _ids;

  String newAssertionId() => _ids.newStepId().replaceFirst('s_', 'a_');

  Result<Map<String, dynamic>> setSensitivePaths(
    Pipeline pipeline,
    String stepId,
    List<List<Object>> paths,
  ) {
    if (paths.any((path) => path.isEmpty)) {
      return const Result.failure(ValidationFailure('Invalid sensitive path.'));
    }
    final valid = const PipelineSensitivePaths().parse(
      const PipelineSensitivePaths().format(paths),
    );
    if (valid case Err(:final failure)) return Result.failure(failure);
    return _edit(pipeline, (steps) {
      final step = steps[_index(steps, stepId)];
      if (paths.isEmpty) {
        step.remove('sensitivePaths');
      } else {
        step['sensitivePaths'] = valid.valueOrNull;
      }
    });
  }

  Result<Map<String, dynamic>> saveAssertion(
    Pipeline pipeline,
    String stepId,
    Map<String, dynamic> assertion,
  ) {
    if (!const PipelineAssertions().isValid({...assertion, 'enabled': true})) {
      return const Result.failure(ValidationFailure('Invalid assertion.'));
    }
    if (assertion['enabled'] != null && assertion['enabled'] is! bool) {
      return const Result.failure(
        ValidationFailure('Invalid assertion state.'),
      );
    }
    return _edit(pipeline, (steps) {
      final step = steps[_index(steps, stepId)];
      final assertions =
          (step['assertions'] ??= <Map<String, dynamic>>[]) as List;
      final id = assertion['id'];
      final matches = assertions
          .where((item) => item is Map && item['id'] == id)
          .length;
      if (matches > 1) throw const FormatException();
      final index = assertions.indexWhere(
        (item) => item is Map && item['id'] == id,
      );
      if (index < 0) {
        assertions.add(assertion);
      } else {
        assertions[index] = assertion;
      }
    });
  }

  Result<Map<String, dynamic>> removeAssertion(
    Pipeline pipeline,
    String stepId,
    String assertionId,
  ) => _edit(pipeline, (steps) {
    final step = steps[_index(steps, stepId)];
    final assertions =
        (step['assertions'] ??= <Map<String, dynamic>>[]) as List;
    final matches = assertions
        .where((item) => item is Map && item['id'] == assertionId)
        .length;
    if (matches != 1) throw const FormatException();
    assertions.removeWhere((item) => item is Map && item['id'] == assertionId);
  });

  Result<Map<String, dynamic>> add(Pipeline pipeline, SavedRequest request) =>
      _edit(pipeline, (steps) {
        steps.add(
          PipelineStep(
            id: _ids.newStepId(),
            name: request.name,
            requestId: request.id,
          ).toJson(),
        );
      });

  Result<Map<String, dynamic>> remove(Pipeline pipeline, String stepId) =>
      _edit(pipeline, (steps) => steps.removeAt(_index(steps, stepId)));

  Result<Map<String, dynamic>> replaceRequest(
    Pipeline pipeline,
    String stepId,
    SavedRequest request,
  ) => _edit(
    pipeline,
    (steps) => steps[_index(steps, stepId)]['requestId'] = request.id,
  );

  Result<Map<String, dynamic>> setUrlOverride(
    Pipeline pipeline,
    String stepId,
    Map<String, dynamic> override,
  ) {
    final target = override['target'];
    if (target is! Map || target['kind'] != 'url') {
      return const Result.failure(
        ValidationFailure('Invalid override target.'),
      );
    }
    return _edit(pipeline, (steps) {
      final step = steps[_index(steps, stepId)];
      final overrides =
          (step['overrides'] ??= <Map<String, dynamic>>[]) as List;
      overrides.removeWhere((item) => _isUrl(item as Map<String, dynamic>));
      overrides.add(override);
    });
  }

  Result<Map<String, dynamic>> resetUrlOverride(
    Pipeline pipeline,
    String stepId,
  ) => _edit(pipeline, (steps) {
    final step = steps[_index(steps, stepId)];
    final overrides = (step['overrides'] ??= <Map<String, dynamic>>[]) as List;
    overrides.removeWhere((item) => _isUrl(item as Map<String, dynamic>));
  });

  bool _isUrl(Map<String, dynamic> item) {
    final target = item['target'];
    return target is Map && target['kind'] == 'url';
  }

  Result<Map<String, dynamic>> setBodyOverride(
    Pipeline pipeline,
    String stepId,
    Map<String, dynamic> override,
  ) {
    final target = override['target'];
    if (target is! Map || target['kind'] != 'body') {
      return const Result.failure(
        ValidationFailure('Invalid override target.'),
      );
    }
    return _edit(pipeline, (steps) {
      final step = steps[_index(steps, stepId)];
      final overrides =
          (step['overrides'] ??= <Map<String, dynamic>>[]) as List;
      overrides.removeWhere((item) => _isBody(item as Map<String, dynamic>));
      overrides.add(override);
    });
  }

  Result<Map<String, dynamic>> resetBodyOverride(
    Pipeline pipeline,
    String stepId,
  ) => _edit(pipeline, (steps) {
    final step = steps[_index(steps, stepId)];
    final overrides = (step['overrides'] ??= <Map<String, dynamic>>[]) as List;
    overrides.removeWhere((item) => _isBody(item as Map<String, dynamic>));
  });

  bool _isBody(Map<String, dynamic> item) {
    final target = item['target'];
    return target is Map && target['kind'] == 'body';
  }

  Result<Map<String, dynamic>> setHeaderOverride(
    Pipeline pipeline,
    String stepId,
    Map<String, dynamic> override,
  ) => _setKeyedOverride(
    pipeline,
    stepId,
    override,
    PipelineKeyedOverrideKind.header,
  );

  Result<Map<String, dynamic>> resetHeaderOverride(
    Pipeline pipeline,
    String stepId,
    String name,
  ) => _resetKeyedOverride(
    pipeline,
    stepId,
    name,
    PipelineKeyedOverrideKind.header,
  );

  Result<Map<String, dynamic>> setQueryOverride(
    Pipeline pipeline,
    String stepId,
    Map<String, dynamic> override,
  ) => _setKeyedOverride(
    pipeline,
    stepId,
    override,
    PipelineKeyedOverrideKind.query,
  );

  Result<Map<String, dynamic>> resetQueryOverride(
    Pipeline pipeline,
    String stepId,
    String name,
  ) => _resetKeyedOverride(
    pipeline,
    stepId,
    name,
    PipelineKeyedOverrideKind.query,
  );

  Result<Map<String, dynamic>> _setKeyedOverride(
    Pipeline pipeline,
    String stepId,
    Map<String, dynamic> override,
    PipelineKeyedOverrideKind kind,
  ) {
    final target = override['target'];
    if (target is! Map ||
        target['kind'] != kind.name ||
        target['key'] is! String) {
      return const Result.failure(
        ValidationFailure('Invalid override target.'),
      );
    }
    final key = target['key'] as String;
    return _edit(pipeline, (steps) {
      final step = steps[_index(steps, stepId)];
      final overrides =
          (step['overrides'] ??= <Map<String, dynamic>>[]) as List;
      overrides.removeWhere(
        (item) => _matchesKey(item as Map<String, dynamic>, key, kind),
      );
      overrides.add(override);
    });
  }

  Result<Map<String, dynamic>> _resetKeyedOverride(
    Pipeline pipeline,
    String stepId,
    String name,
    PipelineKeyedOverrideKind kind,
  ) => _edit(pipeline, (steps) {
    final step = steps[_index(steps, stepId)];
    final overrides = (step['overrides'] ??= <Map<String, dynamic>>[]) as List;
    overrides.removeWhere(
      (item) => _matchesKey(item as Map<String, dynamic>, name, kind),
    );
  });

  bool _matchesKey(
    Map<String, dynamic> item,
    String name,
    PipelineKeyedOverrideKind kind,
  ) {
    final target = item['target'];
    if (target is! Map ||
        target['kind'] != kind.name ||
        target['key'] is! String) {
      return false;
    }
    final key = target['key'] as String;
    return kind == PipelineKeyedOverrideKind.header
        ? key.toLowerCase() == name.toLowerCase()
        : key == name;
  }

  Result<Map<String, dynamic>> duplicate(Pipeline pipeline, String stepId) {
    try {
      return Result.success(_ids.duplicateStep(pipeline, stepId));
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Step could not be duplicated.'),
      );
    }
  }

  Result<Map<String, dynamic>> setEnabled(
    Pipeline pipeline,
    String stepId,
    bool enabled,
  ) => _edit(
    pipeline,
    (steps) => steps[_index(steps, stepId)]['enabled'] = enabled,
  );

  Result<Map<String, dynamic>> setTimeout(
    Pipeline pipeline,
    String stepId,
    int? timeoutMs,
  ) {
    if (timeoutMs != null && (timeoutMs < 1000 || timeoutMs > 300000)) {
      return const Result.failure(
        ValidationFailure('Timeout must be between 1 and 300 seconds.'),
      );
    }
    return _edit(pipeline, (steps) {
      final step = steps[_index(steps, stepId)];
      if (timeoutMs == null) {
        step.remove('timeoutMs');
      } else {
        step['timeoutMs'] = timeoutMs;
      }
    });
  }

  Result<Map<String, dynamic>> rename(
    Pipeline pipeline,
    String stepId,
    String name,
  ) {
    final valid = validateName(name, label: 'Step name');
    if (valid.failure != null) return Result.failure(valid.failure!);
    return _edit(
      pipeline,
      (steps) => steps[_index(steps, stepId)]['name'] = valid.name!,
    );
  }

  Result<Map<String, dynamic>> move(
    Pipeline pipeline,
    String stepId,
    int newIndex,
  ) => _edit(pipeline, (steps) {
    if (newIndex < 0 || newIndex >= steps.length) throw const FormatException();
    final step = steps.removeAt(_index(steps, stepId));
    steps.insert(newIndex, step);
  });

  Result<List<String>> dependents(Pipeline pipeline, String stepId) {
    try {
      final definition = PipelineDefinition.fromPipeline(pipeline);
      return Result.success([
        for (final step in definition.steps)
          if (const PipelineBindingExtractor()
              .extract(step.overrides)
              .any((reference) => reference.stepId == stepId))
            step.id,
      ]);
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Could not inspect step dependencies.'),
      );
    }
  }

  Result<Map<String, dynamic>> _edit(
    Pipeline pipeline,
    void Function(List<Map<String, dynamic>>) change,
  ) {
    try {
      final parsed = PipelineDefinition.fromPipeline(pipeline);
      if (parsed.steps.map((step) => step.id).toSet().length !=
          parsed.steps.length) {
        throw const FormatException();
      }
      final definition =
          jsonDecode(jsonEncode(pipeline.definition)) as Map<String, dynamic>;
      change((definition['steps'] as List).cast<Map<String, dynamic>>());
      return Result.success(definition);
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Pipeline definition could not be edited.'),
      );
    } on JsonUnsupportedObjectError {
      return const Result.failure(
        ValidationFailure('Pipeline definition could not be edited.'),
      );
    }
  }

  int _index(List<Map<String, dynamic>> steps, String id) {
    final index = steps.indexWhere((step) => step['id'] == id);
    if (index < 0) throw const FormatException();
    return index;
  }
}
