import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_preview.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_diagnostics_view.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/workspaces/workspaces.dart';

class PipelineRequestPreviewDialog extends ConsumerWidget {
  const PipelineRequestPreviewDialog({
    required this.workspaceId,
    required this.step,
    required this.draft,
    super.key,
  });
  final PipelineStep step;
  final String workspaceId;
  final HttpRequestDraft draft;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final environmentId = ref.watch(activeEnvironmentIdProvider);
    final workspace = ref.watch(currentWorkspaceProvider);
    final workspaceMatches =
        !workspace.isLoading && workspace.asData?.value.id == workspaceId;
    final environments = environmentId == null || !workspaceMatches
        ? null
        : ref.watch(environmentsProvider);
    Widget content;
    if (workspace.isLoading || (environments?.isLoading ?? false)) {
      content = const Center(child: CircularProgressIndicator());
    } else if (!workspaceMatches) {
      content = const Text('The pipeline workspace is no longer active.');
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
                      item.workspaceId == workspaceId,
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
