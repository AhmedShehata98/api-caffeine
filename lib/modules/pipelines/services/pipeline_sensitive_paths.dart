import 'dart:convert';

import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';

class PipelineSensitivePaths {
  const PipelineSensitivePaths();

  Result<List<List<Object>>> parse(String text) {
    final paths = <List<Object>>[];
    final seen = <String>{};
    for (final line in const LineSplitter().convert(text)) {
      final input = line.trim();
      if (input.isEmpty) continue;
      try {
        final reference = const PipelineExpressionParser().parse(
          '{{steps._.response.$input}}',
        );
        final path = <Object>[reference.responseField!, ...reference.path];
        if (path.first == 'headers' &&
            (path.length > 3 ||
                (path.length > 1 && path[1] is! String) ||
                (path.length == 3 && path[2] is! int))) {
          throw const FormatException();
        }
        final key = jsonEncode(path);
        if (!seen.add(key)) {
          return const Result.failure(
            ValidationFailure('Remove duplicate paths.'),
          );
        }
        paths.add(path);
      } on FormatException {
        return const Result.failure(
          ValidationFailure('Enter one valid response path per line.'),
        );
      }
    }
    return Result.success(paths);
  }

  String format(List<List<Object>> paths) => paths
      .map((path) {
        final buffer = StringBuffer(path.first);
        for (final part in path.skip(1)) {
          buffer.write(part is int ? '[$part]' : '[${jsonEncode(part)}]');
        }
        return buffer.toString();
      })
      .join('\n');
}
