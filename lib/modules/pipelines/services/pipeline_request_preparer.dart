import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_overrides.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_url.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Builds an effective request from a saved draft and step overrides.
class PipelineRequestPreparer {
  const PipelineRequestPreparer(this.requests);

  final HeadlessRequestService requests;

  Result<PreparedRequest> prepare({
    required HttpRequestDraft draft,
    required List<Map<String, dynamic>> overrides,
    required PipelineValueResolver resolver,
  }) {
    String? resolvedUrl;
    for (final override in overrides) {
      final target = override['target'];
      if (target is! Map || target['kind'] != 'url') continue;
      if (override['operation'] != 'set' || !override.containsKey('value')) {
        return const Result.failure(ValidationFailure('Invalid URL override.'));
      }
      final result = resolver.resolve(override['value']);
      if (result case Err(:final failure)) return Result.failure(failure);
      final value = (result as Success<Object?>).value;
      if (value is! String) {
        return const Result.failure(ValidationFailure('Invalid URL override.'));
      }
      resolvedUrl = value;
    }
    final filtered = const PipelineInheritedUrl().filter(
      draft.url,
      overrides,
      VariableResolver(resolver.environment),
    );
    final overridesBody = overrides.any((override) {
      final target = override['target'];
      return target is Map && target['kind'] == 'body';
    });
    final prepared = requests.prepare(
      draft.copyWith(
        url: filtered,
        body: overridesBody ? const RequestBody() : draft.body,
      ),
      resolver.environment,
      resolvedUrl: resolvedUrl,
    );
    if (prepared case Err(:final failure)) return Result.failure(failure);
    return const PipelineRequestOverrides().apply(
      request: (prepared as Success<PreparedRequest>).value,
      bodyType: draft.body.type,
      overrides: overrides.where((override) {
        final target = override['target'];
        return target is! Map || target['kind'] != 'url';
      }).toList(),
      resolver: resolver,
    );
  }
}
