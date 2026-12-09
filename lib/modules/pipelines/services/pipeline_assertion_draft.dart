import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_body_override.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';

/// Converts editor input to the persisted assertion format.
class PipelineAssertionDraft {
  const PipelineAssertionDraft();

  Result<Map<String, dynamic>> build({
    required String id,
    required String source,
    required String operator,
    required bool enabled,
    String path = '',
    String expected = '',
    String maximum = '',
  }) {
    final assertion = <String, dynamic>{
      'id': id,
      'source': source,
      'operator': operator,
      'enabled': enabled,
    };
    if (source == 'status') {
      final min = int.tryParse(expected.trim());
      final max = int.tryParse(maximum.trim());
      if (min == null ||
          min < 100 ||
          min > 599 ||
          (operator == 'in_range' && (max == null || max < min || max > 599))) {
        return const Result.failure(
          ValidationFailure('Enter valid HTTP status codes from 100 to 599.'),
        );
      }
      assertion['expected'] = operator == 'in_range'
          ? {'min': min, 'max': max}
          : min;
    } else if (source == 'body') {
      assertion['path'] = path.trim();
      if (operator == 'equals') {
        final parsed = const PipelineBodyOverride().json(
          expected,
          interpretBindings: false,
        );
        if (parsed case Err(:final failure)) {
          return Result.failure(
            ValidationFailure(
              failure.message.contains('sensitive')
                  ? 'Do not store credentials in assertion values.'
                  : 'Enter a valid JSON value (up to 1 MiB).',
            ),
          );
        }
        final value = (parsed.valueOrNull!['value'] as Map)['value'];
        try {
          final trimmed = path.trim();
          if (!trimmed.startsWith(r'$')) throw const FormatException();
          final reference = const PipelineExpressionParser().parse(
            '{{steps._.response.body${trimmed.substring(1)}}}',
          );
          if (value != null &&
              reference.path.whereType<String>().any(
                isSensitivePipelineQuery,
              )) {
            return const Result.failure(
              ValidationFailure(
                'Do not store credentials in assertion values.',
              ),
            );
          }
        } on FormatException {
          return const Result.failure(
            ValidationFailure('Enter a valid JSON path.'),
          );
        }
        assertion['expected'] = value;
      }
    }
    if (!const PipelineAssertions().isValid({...assertion, 'enabled': true})) {
      return const Result.failure(
        ValidationFailure('Enter a valid assertion and JSON path.'),
      );
    }
    return Result.success(assertion);
  }
}
