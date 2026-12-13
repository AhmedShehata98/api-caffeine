import 'package:api_caffeine/modules/pipelines/services/pipeline_environment.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_value_resolver.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_binding_extractor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_expression_parser.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_variables.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_inherited_url.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/environments/environments.dart';

enum PipelinePreflightTarget {
  request,
  timeout,
  header,
  query,
  url,
  body,
  assertions,
}

class PipelinePreflightIssue {
  const PipelinePreflightIssue(this.message, {this.stepId, this.target});

  final String message;
  final String? stepId;
  final PipelinePreflightTarget? target;
}

/// Checks step ordering and references in override values.
class PipelinePreflight {
  const PipelinePreflight();

  List<PipelinePreflightIssue> validate(
    PipelineDefinition definition, {
    required Set<String> availableRequestIds,
    required Set<String> environmentKeys,
    Map<String, List<PipelineReference>> referencesByStep = const {},
    Map<String, HttpRequestDraft>? requestDrafts,
    Map<String, String>? environmentValues,
    Set<String> missingDeviceSecrets = const {},
  }) {
    String missingVariableMessage(String key) =>
        missingDeviceSecrets.contains(key)
        ? 'Set environment secret "$key" on this device.'
        : 'Environment variable "$key" is not set.';
    final issues = <PipelinePreflightIssue>[];
    final seen = <String>{};
    final availableSources = <String>{};
    if (!definition.steps.any((step) => step.enabled)) {
      issues.add(const PipelinePreflightIssue('Add or enable a step.'));
    }
    for (final step in definition.steps) {
      if (!seen.add(step.id)) {
        issues.add(
          PipelinePreflightIssue('Step IDs must be unique.', stepId: step.id),
        );
      }
      if (!step.enabled) continue;
      if (!availableRequestIds.contains(step.requestId)) {
        issues.add(
          PipelinePreflightIssue(
            'Request is missing or inaccessible.',
            stepId: step.id,
            target: PipelinePreflightTarget.request,
          ),
        );
      }
      final draft = requestDrafts?[step.requestId];
      if (draft != null && environmentValues != null) {
        final missing = const PipelineInheritedVariables().unresolvedBySource(
          step,
          draft,
          environmentValues,
        );
        final overridesUrl = step.overrides.any((override) {
          final target = override['target'];
          return target is Map && target['kind'] == 'url';
        });
        if (!overridesUrl) {
          final resolver = VariableResolver(environmentValues);
          final filtered = const PipelineInheritedUrl().filter(
            draft.url,
            step.overrides,
            resolver,
          );
          final resolved = resolver.resolve(filtered);
          if (resolved.unresolved.isEmpty &&
              RequestBuilder.parseUrl(resolved.text) == null) {
            issues.add(
              PipelinePreflightIssue(
                'The saved request URL is invalid.',
                stepId: step.id,
                target: PipelinePreflightTarget.url,
              ),
            );
          }
        }
        for (final entry in missing.entries) {
          for (final source in entry.value) {
            issues.add(
              PipelinePreflightIssue(
                missingVariableMessage(entry.key),
                stepId: step.id,
                target: switch (source) {
                  PipelineInheritedSource.url => PipelinePreflightTarget.url,
                  PipelineInheritedSource.header =>
                    PipelinePreflightTarget.header,
                  PipelineInheritedSource.auth =>
                    PipelinePreflightTarget.request,
                  PipelineInheritedSource.body => PipelinePreflightTarget.body,
                },
              ),
            );
          }
        }
      }
      if (step.timeoutMs != null &&
          (step.timeoutMs! < 1000 || step.timeoutMs! > 300000)) {
        issues.add(
          PipelinePreflightIssue(
            'Timeout must be between 1 and 300 seconds.',
            stepId: step.id,
            target: PipelinePreflightTarget.timeout,
          ),
        );
      }
      for (final override in step.overrides) {
        if (!_validOverride(override)) {
          issues.add(
            PipelinePreflightIssue(
              'Invalid request override.',
              stepId: step.id,
              target: _overrideTarget(override),
            ),
          );
        }
        final target = override['target'];
        if (draft != null &&
            target is Map &&
            target['kind'] == 'body' &&
            override['operation'] == 'set' &&
            (draft.body.type == BodyType.formData ||
                draft.body.type == BodyType.urlEncoded)) {
          issues.add(
            PipelinePreflightIssue(
              'Body replacement is not supported for form-encoded requests.',
              stepId: step.id,
              target: PipelinePreflightTarget.body,
            ),
          );
        }
        final format = override['bodyFormat'];
        if (draft != null &&
            target is Map &&
            target['kind'] == 'body' &&
            override['operation'] == 'set' &&
            ((format == 'json' && draft.body.type != BodyType.json) ||
                (format == 'raw' &&
                    draft.body.type != BodyType.raw &&
                    draft.body.type != BodyType.none))) {
          issues.add(
            PipelinePreflightIssue(
              'The saved request body type changed. Review this override.',
              stepId: step.id,
              target: PipelinePreflightTarget.body,
            ),
          );
        }
      }
      for (final assertion in step.assertions) {
        if (!const PipelineAssertions().isValid(assertion)) {
          issues.add(
            PipelinePreflightIssue(
              'Invalid assertion.',
              stepId: step.id,
              target: PipelinePreflightTarget.assertions,
            ),
          );
        }
      }
      final references =
          <({PipelineReference reference, PipelinePreflightTarget? target})>[
            for (final reference
                in referencesByStep[step.id] ?? const <PipelineReference>[])
              (reference: reference, target: null),
          ];
      for (final override in step.overrides) {
        final target = _overrideTarget(override);
        try {
          final bindings = const PipelineBindingExtractor().extract([override]);
          references.addAll(
            bindings.map((reference) => (reference: reference, target: target)),
          );
          if (target == PipelinePreflightTarget.url &&
              _validOverride(override) &&
              _invalidDestination(
                override['value'],
                bindings,
                environmentValues,
              )) {
            issues.add(
              PipelinePreflightIssue(
                'The resolved URL override is invalid.',
                stepId: step.id,
                target: target,
              ),
            );
          }
        } on FormatException {
          issues.add(
            PipelinePreflightIssue(
              'Invalid binding expression.',
              stepId: step.id,
              target: target,
            ),
          );
        }
      }
      for (final entry in references) {
        final reference = entry.reference;
        if (reference.environmentKey case final key?) {
          final unresolved = environmentValues != null
              ? unresolvedPipelineVariable(environmentValues, key)
              : environmentKeys.contains(key)
              ? const <String>{}
              : {key};
          for (final missing in unresolved) {
            issues.add(
              PipelinePreflightIssue(
                missingVariableMessage(missing),
                stepId: step.id,
                target: entry.target,
              ),
            );
          }
        } else if (!availableSources.contains(reference.stepId)) {
          issues.add(
            PipelinePreflightIssue(
              'Binding source must be an earlier enabled step.',
              stepId: step.id,
              target: entry.target,
            ),
          );
        }
      }
      availableSources.add(step.id);
    }
    return issues;
  }

  bool _invalidDestination(
    Object? template,
    List<PipelineReference> bindings,
    Map<String, String>? environment,
  ) {
    // Earlier step outputs are only available during execution.
    if (bindings.any((binding) => binding.stepId != null)) return false;
    if (environment == null && bindings.isNotEmpty) return false;
    final resolver = PipelineValueResolver(
      environment: expandPipelineEnvironment(
        environment ?? const {},
        keys: bindings.map((binding) => binding.environmentKey!).toSet(),
      ),
      responses: const {},
    );
    final resolved = resolver.resolve(template);
    // Missing variables get their own actionable issue.
    if (!resolved.isSuccess) return false;
    final value = resolved.valueOrNull;
    return value is! String || RequestBuilder.parseUrl(value) == null;
  }

  PipelinePreflightTarget? _overrideTarget(Map<String, dynamic> override) {
    final target = override['target'];
    if (target is! Map) return null;
    return switch (target['kind']) {
      'header' => PipelinePreflightTarget.header,
      'query' => PipelinePreflightTarget.query,
      'url' => PipelinePreflightTarget.url,
      'body' => PipelinePreflightTarget.body,
      _ => null,
    };
  }

  bool _validOverride(Map<String, dynamic> override) {
    final target = override['target'];
    final operation = override['operation'];
    if (target is! Map || (operation != 'set' && operation != 'remove')) {
      return false;
    }
    if (operation == 'set' && !override.containsKey('value')) return false;
    if (operation == 'remove' && override.containsKey('value')) return false;
    switch (target['kind']) {
      case 'url':
        return operation == 'set';
      case 'body':
        return true;
      case 'header':
        final key = target['key'];
        return key is String &&
            RegExp(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+$").hasMatch(key);
      case 'query':
        final key = target['key'];
        return key is String && key.isNotEmpty;
      default:
        return false;
    }
  }
}
