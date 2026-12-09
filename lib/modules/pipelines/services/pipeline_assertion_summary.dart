import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_diagnostic_json.dart';

class PipelineAssertionSummary {
  const PipelineAssertionSummary({
    required this.status,
    required this.isStatus,
    this.expected,
    this.actual,
  });
  final PipelineAssertionStatus status;
  final bool isStatus;
  final String? expected;
  final String? actual;
}

/// Publishes bounded diagnostics without retaining raw assertion values.
class PipelineAssertionSummaries {
  const PipelineAssertionSummaries();
  static const limit = 100;

  List<PipelineAssertionSummary> build({
    required PipelineStep step,
    required List<PipelineAssertionResult> results,
    required bool sensitiveInputs,
    required Set<String> secretValues,
    PipelineResponsePreview? preview,
    Map<String, String> safeExpected = const {},
  }) {
    final statusSensitive =
        sensitiveInputs ||
        step.sensitivePaths.any((path) => path.firstOrNull == 'status');
    final assertionsById = {
      for (final assertion in step.assertions) assertion['id']: assertion,
    };
    final previewResults =
        sensitiveInputs ||
            step.sensitivePaths.any((path) => path.firstOrNull == 'text')
        ? <String?, PipelineAssertionResult>{}
        : _previewResults(step, preview);
    return List.unmodifiable(
      results.take(limit).map((result) {
        final definition = assertionsById[result.id];
        final isStatus = result.id == null || definition?['source'] == 'status';
        if (!isStatus) {
          final display = previewResults[result.id];
          final actual =
              display == null ||
                  !_hasValue(display.status) ||
                  !_hasValue(result.status)
              ? null
              : _safeValue(result.actual, display.actual);
          final expected = definition?['operator'] == 'exists'
              ? 'Present'
              : safeExpected[result.id] ??
                    (result.status == PipelineAssertionStatus.passed
                        ? actual
                        : null);
          return PipelineAssertionSummary(
            status: result.status,
            isStatus: false,
            expected: expected,
            actual: actual,
          );
        }
        if (statusSensitive) {
          return PipelineAssertionSummary(
            status: result.status,
            isStatus: isStatus,
          );
        }
        return PipelineAssertionSummary(
          status: result.status,
          isStatus: true,
          expected: _safeStatus(result.expected, secretValues),
          actual: _safeStatus(result.actual, secretValues),
        );
      }),
    );
  }

  bool _hasValue(PipelineAssertionStatus status) =>
      status == PipelineAssertionStatus.passed ||
      status == PipelineAssertionStatus.failed;

  String? _safeValue(Object? original, Object? redacted) {
    const json = PipelineDiagnosticJson();
    if (!json.accepts(original) || !json.accepts(redacted)) return null;
    if (!json.equal(original, redacted)) {
      return '"[redacted]"';
    }
    return json.encode(redacted);
  }

  Map<String?, PipelineAssertionResult> _previewResults(
    PipelineStep step,
    PipelineResponsePreview? preview,
  ) {
    if (preview == null || preview.truncated) return const {};
    try {
      jsonDecode(preview.text);
    } on FormatException {
      return const {};
    }
    final assertions = step.assertions
        .where((assertion) => assertion['source'] == 'body')
        .take(limit)
        .toList();
    return {
      for (final result in const PipelineAssertions().evaluate(
        assertions: assertions,
        statusCode: 200,
        body: preview.text,
        validUtf8: true,
      ))
        if (result.id != null) result.id: result,
    };
  }

  String? _safeStatus(Object? value, Set<String> secrets) {
    final String text;
    if (value is int) {
      text = '$value';
    } else if (value is Map && value['min'] is int && value['max'] is int) {
      text = '${value['min']}–${value['max']}';
    } else {
      return null;
    }
    if (secrets.any((secret) => secret.isNotEmpty && text.contains(secret))) {
      return null;
    }
    return text;
  }
}
