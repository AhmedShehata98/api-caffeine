import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_preflight_provider.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelinePreflightDialog extends ConsumerWidget {
  const PipelinePreflightDialog({
    required this.pipeline,
    required this.onSelectStep,
    super.key,
  });

  final Pipeline pipeline;
  final void Function(PipelineStep, PipelinePreflightTarget?) onSelectStep;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final preflight = ref.watch(pipelinePreflightProvider(pipeline));
    final environmentId = ref.watch(activeEnvironmentIdProvider);
    Widget content;
    if (preflight.isLoading) {
      content = const Center(child: CircularProgressIndicator());
    } else if (preflight.hasError) {
      final error = preflight.error;
      content = Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(error is Failure ? error.message : 'Could not check pipeline.'),
          TextButton(
            onPressed: () {
              ref.invalidate(savedRequestsProvider);
              if (environmentId != null) ref.invalidate(environmentsProvider);
            },
            child: const Text('Retry'),
          ),
        ],
      );
    } else {
      content = _IssueList(
        issues: preflight.requireValue,
        definition: PipelineDefinition.fromPipeline(pipeline),
        onSelectStep: onSelectStep,
      );
    }
    return AlertDialog(
      title: const Text('Pipeline check'),
      content: SizedBox(width: 500, height: 300, child: content),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Close'),
        ),
      ],
    );
  }
}

class _IssueList extends StatelessWidget {
  const _IssueList({
    required this.issues,
    required this.definition,
    required this.onSelectStep,
  });
  final List<PipelinePreflightIssue> issues;
  final PipelineDefinition definition;
  final void Function(PipelineStep, PipelinePreflightTarget?) onSelectStep;

  @override
  Widget build(BuildContext context) {
    if (issues.isEmpty) {
      return const Center(
        child: Text(
          'No issues found. The pipeline is checked again before running.',
        ),
      );
    }
    return ListView.builder(
      itemCount: issues.length,
      itemBuilder: (context, index) {
        final issue = issues[index];
        final step = definition.steps
            .where((step) => step.id == issue.stepId)
            .firstOrNull;
        return ListTile(
          leading: Icon(
            Icons.error_outline,
            color: Theme.of(context).colorScheme.error,
          ),
          title: Text(issue.message),
          subtitle: step == null
              ? null
              : Text(step.name, maxLines: 1, overflow: TextOverflow.ellipsis),
          trailing: step == null ? null : const Icon(Icons.chevron_right),
          onTap: step == null
              ? null
              : () {
                  Navigator.pop(context);
                  onSelectStep(step, issue.target);
                },
        );
      },
    );
  }
}
