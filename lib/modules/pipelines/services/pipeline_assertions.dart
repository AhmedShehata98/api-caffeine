import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_reference_resolver.dart';

enum PipelineAssertionStatus {
  passed,
  failed,
  missingValue,
  invalidResponse,
  invalidAssertion,
}

/// Assertion results are runtime data and must be redacted before display.
class PipelineAssertionResult {
  const PipelineAssertionResult({
    required this.id,
    required this.status,
    this.expected,
    this.actual,
  });

  final String? id;
  final PipelineAssertionStatus status;
  final Object? expected;
  final Object? actual;
}

class PipelineAssertions {
  const PipelineAssertions();

  bool isValid(Map<String, dynamic> assertion) {
    final enabled = assertion['enabled'];
    if (enabled != null && enabled is! bool) return false;
    if (enabled == false) return true;
    final id = assertion['id'];
    final source = assertion['source'];
    final operator = assertion['operator'];
    if (id is! String || id.isEmpty) return false;
    if (source == 'status') {
      final expected = assertion['expected'];
      if (operator == 'equals') return expected is int;
      if (operator != 'in_range' || expected is! Map) return false;
      final min = expected['min'];
      final max = expected['max'];
      return min is int && max is int && min <= max;
    }
    final path = assertion['path'];
    if (source != 'body' || path is! String) return false;
    try {
      _bodyPath(path);
    } on FormatException {
      return false;
    }
    if (operator == 'exists') return true;
    return operator == 'equals' && assertion.containsKey('expected');
  }

  /// Call outside the UI isolate for large responses.
  List<PipelineAssertionResult> evaluate({
    required List<Map<String, dynamic>> assertions,
    required int statusCode,
    required String body,
    required bool validUtf8,
  }) {
    final active = assertions
        .where((assertion) => assertion['enabled'] != false)
        .toList();
    final results = <PipelineAssertionResult>[];
    if (!active.any((assertion) => assertion['source'] == 'status')) {
      results.add(
        PipelineAssertionResult(
          id: null,
          status: statusCode >= 200 && statusCode < 300
              ? PipelineAssertionStatus.passed
              : PipelineAssertionStatus.failed,
          expected: const {'min': 200, 'max': 299},
          actual: statusCode,
        ),
      );
    }
    Object? decoded;
    var decodedBody = false;
    var invalidBody = false;
    for (final assertion in active) {
      final id = assertion['id'] is String ? assertion['id'] as String : null;
      if (!isValid(assertion)) {
        results.add(
          PipelineAssertionResult(
            id: id,
            status: PipelineAssertionStatus.invalidAssertion,
          ),
        );
        continue;
      }
      final expected = assertion['expected'];
      if (assertion['source'] == 'status') {
        final passed = assertion['operator'] == 'equals'
            ? statusCode == expected
            : statusCode >= (expected as Map)['min'] &&
                  statusCode <= expected['max'];
        results.add(
          PipelineAssertionResult(
            id: id,
            status: passed
                ? PipelineAssertionStatus.passed
                : PipelineAssertionStatus.failed,
            expected: expected,
            actual: statusCode,
          ),
        );
        continue;
      }
      if (!decodedBody) {
        decodedBody = true;
        if (!validUtf8) {
          invalidBody = true;
        } else {
          try {
            decoded = jsonDecode(body);
          } on FormatException {
            invalidBody = true;
          }
        }
      }
      if (invalidBody) {
        results.add(
          PipelineAssertionResult(
            id: id,
            status: PipelineAssertionStatus.invalidResponse,
            expected: expected,
          ),
        );
        continue;
      }
      final reference = _bodyPath(assertion['path'] as String);
      final value = const PipelineReferenceResolver().resolve(
        reference,
        environment: const {},
        responses: {
          '_': {'body': decoded},
        },
      );
      final passed =
          value.found &&
          (assertion['operator'] == 'exists' || _equal(value.value, expected));
      results.add(
        PipelineAssertionResult(
          id: id,
          status: !value.found
              ? PipelineAssertionStatus.missingValue
              : passed
              ? PipelineAssertionStatus.passed
              : PipelineAssertionStatus.failed,
          expected: expected,
          actual: value.value,
        ),
      );
    }
    return results;
  }

  PipelineReference _bodyPath(String path) {
    if (!path.startsWith(r'$')) {
      throw const FormatException('Expected a JSON path.');
    }
    return const PipelineExpressionParser().parse(
      '{{steps._.response.body${path.substring(1)}}}',
    );
  }

  bool _equal(Object? left, Object? right) {
    if (left is List && right is List) {
      if (left.length != right.length) return false;
      for (var index = 0; index < left.length; index++) {
        if (!_equal(left[index], right[index])) return false;
      }
      return true;
    }
    if (left is Map && right is Map) {
      return left.length == right.length &&
          left.keys.every(
            (key) => right.containsKey(key) && _equal(left[key], right[key]),
          );
    }
    return left.runtimeType == right.runtimeType && left == right;
  }
}
