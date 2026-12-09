import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_reference_resolver.dart';

class PipelineResolvedValue {
  const PipelineResolvedValue(this.value, {required this.sensitive});
  final Object? value;
  final bool sensitive;
}

/// Resolves values in one execution's private context.
class PipelineValueResolver {
  const PipelineValueResolver({
    required this.environment,
    required this.responses,
    this.secretEnvironmentKeys = const {},
    this.sensitiveResponsePaths = const {},
  });

  final Map<String, String> environment;
  final Map<String, Map<String, Object?>> responses;
  final Set<String> secretEnvironmentKeys;

  /// Paths begin with the response field, for example `['body', 'token']`.
  final Map<String, List<List<Object>>> sensitiveResponsePaths;

  Result<Object?> resolve(Object? value) {
    final result = resolveTracked(value);
    return switch (result) {
      Success(:final value) => Result.success(value.value),
      Err(:final failure) => Result.failure(failure),
    };
  }

  Result<PipelineResolvedValue> resolveTracked(Object? value) {
    try {
      return Result.success(_resolve(value));
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Invalid binding expression.'),
      );
    } on _BindingFailure catch (error) {
      return Result.failure(ValidationFailure(error.message));
    }
  }

  PipelineResolvedValue _resolve(Object? value) {
    if (value is List) {
      final items = value.map(_resolve).toList();
      return PipelineResolvedValue([
        for (final item in items) item.value,
      ], sensitive: items.any((item) => item.sensitive));
    }
    if (value is! Map<String, dynamic>) {
      return PipelineResolvedValue(value, sensitive: false);
    }
    switch (value['kind']) {
      case 'literal':
        if (!value.containsKey('value')) throw const FormatException();
        return PipelineResolvedValue(value['value'], sensitive: false);
      case 'reference':
        return _reference(
          const PipelineBindingExtractor().parseReference(value),
        );
      case 'template':
        final template = value['text'];
        if (template is! String) throw const FormatException();
        final result = StringBuffer();
        var sensitive = false;
        var previous = 0;
        for (final binding in const PipelineBindingExtractor().parseTemplate(
          template,
        )) {
          result.write(template.substring(previous, binding.start));
          final resolved = _reference(binding.reference);
          sensitive = sensitive || resolved.sensitive;
          if (resolved.value is Map || resolved.value is List) {
            throw const _BindingFailure(
              'Cannot insert an object or array into text.',
            );
          }
          result.write(
            resolved.value == null ? 'null' : resolved.value.toString(),
          );
          previous = binding.end;
        }
        result.write(template.substring(previous));
        return PipelineResolvedValue(result.toString(), sensitive: sensitive);
      default:
        final items = {
          for (final entry in value.entries) entry.key: _resolve(entry.value),
        };
        return PipelineResolvedValue({
          for (final entry in items.entries) entry.key: entry.value.value,
        }, sensitive: items.values.any((item) => item.sensitive));
    }
  }

  PipelineResolvedValue _reference(PipelineReference reference) {
    final result = const PipelineReferenceResolver().resolve(
      reference,
      environment: environment,
      responses: responses,
    );
    if (!result.found) {
      throw const _BindingFailure('Binding value is unavailable.');
    }
    return PipelineResolvedValue(
      result.value,
      sensitive: _sensitive(reference),
    );
  }

  bool _sensitive(PipelineReference reference) {
    if (reference.environmentKey case final key?) {
      return secretEnvironmentKeys.contains(key);
    }
    // A server may repeat a secret in another field or header. Treat all
    // response data as sensitive once any part is known to contain a secret.
    if (reference.responseField != 'status' &&
        ((sensitiveResponsePaths[reference.stepId]?.isNotEmpty ?? false) ||
            _hasSensitiveHeaders(reference.stepId))) {
      return true;
    }
    final path = <Object>[reference.responseField!, ...reference.path];
    if (reference.responseField == 'headers' && reference.path.isEmpty) {
      return true;
    }
    if (reference.responseField == 'headers' &&
        reference.path.firstOrNull is String) {
      final name = (reference.path.first as String).toLowerCase();
      if (const {
        'authorization',
        'proxy-authorization',
        'cookie',
        'set-cookie',
        'x-api-key',
      }.contains(name)) {
        return true;
      }
    }
    for (final marked
        in sensitiveResponsePaths[reference.stepId] ?? const <List<Object>>[]) {
      if ((reference.responseField == 'text' && marked.firstOrNull == 'body') ||
          (reference.responseField == 'body' && marked.firstOrNull == 'text')) {
        return true;
      }
      final common = marked.length < path.length ? marked.length : path.length;
      var matches = true;
      for (var index = 0; index < common; index++) {
        final left = marked[index];
        final right = path[index];
        final headerName =
            index == 1 &&
            marked.first == 'headers' &&
            reference.responseField == 'headers';
        if (headerName && left is String && right is String) {
          if (left.toLowerCase() == right.toLowerCase()) continue;
        } else if (left == right) {
          continue;
        }
        matches = false;
        break;
      }
      if (matches) return true;
    }
    return false;
  }

  bool _hasSensitiveHeaders(String? stepId) {
    final headers = responses[stepId]?['headers'];
    if (headers is! Map) return false;
    return headers.keys.whereType<String>().any(
      (name) => const {
        'authorization',
        'proxy-authorization',
        'cookie',
        'set-cookie',
        'x-api-key',
      }.contains(name.toLowerCase()),
    );
  }
}

class _BindingFailure implements Exception {
  const _BindingFailure(this.message);
  final String message;
}
