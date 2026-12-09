import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_query_override.dart';

class PipelineUrlOverride {
  const PipelineUrlOverride();

  Result<Map<String, dynamic>> set(String text) {
    final template = text.trim();
    if (template.isEmpty ||
        template.contains('\r') ||
        template.contains('\n')) {
      return const Result.failure(
        ValidationFailure('Enter a valid URL or variable expression.'),
      );
    }
    try {
      final bindings = const PipelineBindingExtractor().parseTemplate(template);
      final literals = StringBuffer();
      var literalStart = 0;
      for (final binding in bindings) {
        literals.write(template.substring(literalStart, binding.start));
        literalStart = binding.end;
      }
      literals.write(template.substring(literalStart));
      final literalText = literals.toString();
      final decodedTemplate = Uri.decodeQueryComponent(literalText);
      final markers = <String>{};
      final masked = StringBuffer();
      var position = 0;
      for (var index = 0; index < bindings.length; index++) {
        final binding = bindings[index];
        var marker = 'pipelinevariable${index}placeholder';
        while (literalText.contains(marker) ||
            decodedTemplate.contains(marker)) {
          marker = '${marker}x';
        }
        markers.add(marker);
        masked.write(template.substring(position, binding.start));
        masked.write(marker);
        position = binding.end;
      }
      masked.write(template.substring(position));
      final uri = Uri.tryParse(masked.toString());
      if (uri == null ||
          (uri.hasScheme && !{'http', 'https'}.contains(uri.scheme)) ||
          (bindings.isEmpty &&
              (!{'http', 'https'}.contains(uri.scheme) || uri.host.isEmpty))) {
        return const Result.failure(
          ValidationFailure('Enter a valid HTTP or HTTPS URL.'),
        );
      }
      if (uri.userInfo.isNotEmpty) {
        return const Result.failure(
          ValidationFailure(
            'Do not include credentials in a URL. Use a secret variable containing the full URL.',
          ),
        );
      }
      for (final entry in uri.queryParametersAll.entries) {
        if (isSensitivePipelineQuery(entry.key) &&
            entry.value.any((value) => !markers.contains(value))) {
          return const Result.failure(
            ValidationFailure(
              'Use a single variable reference for sensitive URL parameters.',
            ),
          );
        }
      }
    } on FormatException {
      return const Result.failure(
        ValidationFailure('Invalid URL or variable expression.'),
      );
    }
    return Result.success({
      'target': {'kind': 'url'},
      'operation': 'set',
      'value': {'kind': 'template', 'text': template},
    });
  }
}
