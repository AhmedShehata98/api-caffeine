import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_variables.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_input_sensitivity.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preparer.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_secret_keys.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Prepares a request without sending it or retaining its resolved values.
class PipelineRequestPreview {
  const PipelineRequestPreview(this.requests);
  final HeadlessRequestService requests;

  PipelineRequestDiagnostics? build({
    required PipelineStep step,
    required HttpRequestDraft draft,
    required Map<String, String> environment,
    required Set<String> secretKeys,
  }) {
    if (const PipelineInheritedVariables()
        .unresolvedBySource(step, draft, environment)
        .isNotEmpty) {
      return null;
    }
    final variables = VariableResolver(environment);
    final expanded = <String, String>{};
    for (final key in environment.keys) {
      final value = variables.resolve('{{$key}}');
      if (value.unresolved.isEmpty) expanded[key] = value.text;
    }
    final sensitiveKeys = pipelineSecretKeys(environment, secretKeys);
    final resolver = PipelineValueResolver(
      environment: expanded,
      secretEnvironmentKeys: sensitiveKeys,
      responses: const {},
    );
    final prepared = PipelineRequestPreparer(requests)
        .prepare(draft: draft, overrides: step.overrides, resolver: resolver)
        .valueOrNull;
    if (prepared == null) return null;
    return const PipelineRequestDiagnosticsBuilder().build(
      request: prepared,
      sensitiveInputs: const PipelineInputSensitivity().containsSecrets(
        step,
        draft,
        resolver,
      ),
      secretValues: {for (final key in sensitiveKeys) ?expanded[key]},
    );
  }
}
