import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';

/// Validates a pipeline-local header override before it is persisted.
class PipelineHeaderOverride {
  const PipelineHeaderOverride();

  Result<Map<String, dynamic>> set(String name, String template) {
    final key = name.trim();
    final failure = _validateName(key);
    if (failure != null) return Result.failure(failure);
    if (template.contains('\r') || template.contains('\n')) {
      return const Result.failure(
        ValidationFailure('Header values cannot contain line breaks.'),
      );
    }
    try {
      final bindings = const PipelineBindingExtractor().parseTemplate(template);
      if (_sensitive(key) && !_safeSensitiveTemplate(template, bindings)) {
        return const Result.failure(
          ValidationFailure(
            'Use a single variable reference for sensitive headers. An optional Bearer prefix is allowed.',
          ),
        );
      }
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Invalid variable expression.'),
      );
    }
    return Result.success({
      'target': {'kind': 'header', 'key': key},
      'operation': 'set',
      'value': {'kind': 'template', 'text': template},
    });
  }

  Result<Map<String, dynamic>> suppress(String name) {
    final key = name.trim();
    final failure = _validateName(key);
    if (failure != null) return Result.failure(failure);
    return Result.success({
      'target': {'kind': 'header', 'key': key},
      'operation': 'remove',
    });
  }

  ValidationFailure? _validateName(String key) =>
      RegExp(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+$").hasMatch(key)
      ? null
      : const ValidationFailure('Enter a valid HTTP header name.');

  bool _sensitive(String key) => const {
    'authorization',
    'proxy-authorization',
    'cookie',
    'set-cookie',
    'x-api-key',
  }.contains(key.toLowerCase());

  bool _safeSensitiveTemplate(
    String text,
    List<PipelineTemplateBinding> bindings,
  ) {
    if (bindings.length != 1) return false;
    final binding = bindings.single;
    final prefix = text.substring(0, binding.start);
    return (prefix.isEmpty || prefix.toLowerCase() == 'bearer ') &&
        binding.end == text.length;
  }
}
