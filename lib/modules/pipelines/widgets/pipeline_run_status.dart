import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';

class PipelineRunStatusView extends StatelessWidget {
  const PipelineRunStatusView({required this.controller, super.key});
  final PipelineRunController controller;

  @override
  Widget build(BuildContext context) {
    final String message;
    if (controller.stopping) {
      message = 'Stopping pipeline. Editing is locked.';
    } else if (controller.running) {
      message = 'Running pipeline. Editing is locked.';
    } else if (controller.cancelledBeforeStart) {
      message = 'Pipeline cancelled.';
    } else if (controller.failure case final failure?) {
      message = failure.message;
    } else {
      message = switch (controller.result?.status) {
        PipelineRunStatus.passed => 'Pipeline passed.',
        PipelineRunStatus.failed => 'Pipeline failed.',
        PipelineRunStatus.cancelled => 'Pipeline cancelled.',
        null => '',
      };
    }
    if (message.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Semantics(
        container: true,
        liveRegion: true,
        child: MotionReveal(
          key: ValueKey(message),
          duration: AppMotion.fast,
          child: Text(message),
        ),
      ),
    );
  }
}

class PipelineStepStatusView extends StatelessWidget {
  const PipelineStepStatusView({required this.result, super.key});
  final PipelineStepResult result;

  @override
  Widget build(BuildContext context) {
    final label = switch (result.status) {
      PipelineStepStatus.pending => 'Pending',
      PipelineStepStatus.running => 'Running',
      PipelineStepStatus.passed => 'Passed',
      PipelineStepStatus.failed => 'Failed',
      PipelineStepStatus.skipped => switch (result.skipReason) {
        PipelineSkipReason.earlierFailure => 'Skipped · earlier step failed',
        PipelineSkipReason.cancelled => 'Skipped · run cancelled',
        null => 'Skipped',
      },
      PipelineStepStatus.disabled => 'Disabled',
      PipelineStepStatus.cancelled => 'Cancelled',
    };
    final duration = result.duration;
    return Text(
      duration == null ? label : '$label · ${duration.inMilliseconds} ms',
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
  }
}
