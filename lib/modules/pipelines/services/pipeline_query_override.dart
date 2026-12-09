import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';

bool isSensitivePipelineQuery(String name) => const {
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'apikey',
  'password',
  'secret',
  'clientsecret',
  'authorization',
}.contains(name.toLowerCase().replaceAll(RegExp(r'[-_\s]'), ''));

class PipelineQueryOverride {
  const PipelineQueryOverride();

  Result<Map<String, dynamic>> set(String name, String template) {
    final failure = _validateName(name);
    if (failure != null) return Result.failure(failure);
    try {
      final bindings = const PipelineBindingExtractor().parseTemplate(template);
      if (isSensitivePipelineQuery(name) &&
          (bindings.length != 1 ||
              bindings.single.start != 0 ||
              bindings.single.end != template.length)) {
        return const Result.failure(
          ValidationFailure(
            'Use a single variable reference for sensitive parameters.',
          ),
        );
      }
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Invalid variable expression.'),
      );
    }
    return Result.success({
      'target': {'kind': 'query', 'key': name},
      'operation': 'set',
      'value': {'kind': 'template', 'text': template},
    });
  }

  Result<Map<String, dynamic>> suppress(String name) {
    final failure = _validateName(name);
    if (failure != null) return Result.failure(failure);
    return Result.success({
      'target': {'kind': 'query', 'key': name},
      'operation': 'remove',
    });
  }

  ValidationFailure? _validateName(String name) =>
      name.trim().isEmpty || name.contains('\r') || name.contains('\n')
      ? const ValidationFailure('Enter a valid query parameter name.')
      : null;
}
