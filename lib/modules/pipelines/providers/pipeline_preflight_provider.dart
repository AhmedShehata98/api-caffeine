import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Live checks against the currently selected environment and saved requests.
final pipelinePreflightProvider = Provider.autoDispose
    .family<AsyncValue<List<PipelinePreflightIssue>>, Pipeline>((
      ref,
      pipeline,
    ) {
      final requests = ref.watch(savedRequestsProvider);
      final environmentId = ref.watch(activeEnvironmentIdProvider);
      final environments = environmentId == null
          ? null
          : ref.watch(environmentsProvider);
      if (requests.isLoading || (environments?.isLoading ?? false)) {
        return const AsyncLoading();
      }
      if (requests.hasError || (environments?.hasError ?? false)) {
        final error = requests.error ?? environments!.error!;
        return AsyncError(
          error,
          requests.stackTrace ?? environments?.stackTrace ?? StackTrace.current,
        );
      }
      final environment = environmentId == null
          ? null
          : environments!.requireValue
                .where(
                  (item) =>
                      item.id == environmentId &&
                      item.workspaceId == pipeline.workspaceId,
                )
                .firstOrNull;
      if (environmentId != null && environment == null) {
        return const AsyncData([
          PipelinePreflightIssue(
            'Selected environment is missing or inaccessible.',
          ),
        ]);
      }
      final drafts = {
        for (final request in requests.requireValue) request.id: request.draft,
      };
      final values = environment?.values ?? <String, String>{};
      try {
        return AsyncData(
          const PipelinePreflight().validate(
            PipelineDefinition.fromPipeline(pipeline),
            availableRequestIds: drafts.keys.toSet(),
            environmentKeys: values.keys.toSet(),
            requestDrafts: drafts,
            environmentValues: values,
            missingDeviceSecrets: {
              if (environment != null)
                for (final variable in environment.variables)
                  if (variable.enabled &&
                      variable.secret &&
                      variable.missingOnDevice)
                    variable.key.trim(),
            },
          ),
        );
      } on FormatException catch (error, stackTrace) {
        return AsyncError(error, stackTrace);
      }
    });
