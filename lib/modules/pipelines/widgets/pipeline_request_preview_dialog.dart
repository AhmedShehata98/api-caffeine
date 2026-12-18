import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preview.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_diagnostics_view.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/project/project.dart';

class PipelineRequestPreviewDialog extends ConsumerWidget {
  const PipelineRequestPreviewDialog({
    required this.projectId,
    required this.step,
    required this.draft,
    super.key,
  });
  final PipelineStep step;
  final String projectId;
  final HttpRequestDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final environmentId = ref.watch(activeEnvironmentIdProvider);
    final project = ref.watch(currentProjectProvider);
    final projectMatches =
        !project.isLoading && project.asData?.value.id == projectId;
    final environments = environmentId == null || !projectMatches
        ? null
        : ref.watch(environmentsProvider);
    Widget content;
    if (project.isLoading || (environments?.isLoading ?? false)) {
      content = const Center(child: CircularProgressIndicator());
    } else if (!projectMatches) {
      content = const Text('The pipeline project is no longer active.');
    } else if (environments?.hasError ?? false) {
      content = Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text('Could not load the selected environment.'),
          TextButton(
            onPressed: () => ref.invalidate(environmentsProvider),
            child: const Text('Retry'),
          ),
        ],
      );
    } else {
      final environment = environmentId == null
          ? null
          : environments!.requireValue
                .where(
                  (item) =>
                      item.id == environmentId &&
                      item.projectId == projectId,
                )
                .firstOrNull;
      if (environmentId != null && environment == null) {
        content = const Text(
          'Selected environment is missing or inaccessible.',
        );
      } else {
        final preview =
            PipelineRequestPreview(ref.read(headlessRequestServiceProvider))
                .build(
                  step: step,
                  draft: draft,
                  environment: environment?.values ?? const {},
                  secretKeys: {
                    if (environment != null)
                      for (final variable in environment.variables)
                        if (variable.enabled &&
                            variable.secret &&
                            !variable.missingOnDevice &&
                            variable.key.trim().isNotEmpty)
                          variable.key.trim(),
                  },
                );
        content = preview == null
            ? const Text(
                'Preview unavailable. Check the request and environment; earlier step values are available only during execution.',
              )
            : PipelineRequestDiagnosticsView(request: preview);
      }
    }
    return AlertDialog(
      title: const Text('Preview request'),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(child: content),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}
