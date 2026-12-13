import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/method_pill.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_run_status.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

enum PipelineStepAction {
  moveUp,
  moveDown,
  rename,
  timeout,
  toggle,
  duplicate,
  remove,
}

class PipelineStepList extends StatefulWidget {
  const PipelineStepList({
    super.key,
    required this.steps,
    required this.selectedStepId,
    required this.focusStepId,
    required this.runSteps,
    required this.requests,
    required this.requestDetailsLoading,
    required this.issueCounts,
    required this.onSelectStep,
    required this.onStepAction,
    required this.onReorderStep,
  });
  final List<PipelineStep> steps;
  final String? selectedStepId;
  final String? focusStepId;
  final Map<String, PipelineStepResult> runSteps;
  final Map<String, SavedRequest> requests;
  final bool requestDetailsLoading;
  final Map<String, int> issueCounts;
  final ValueChanged<PipelineStep?> onSelectStep;
  final void Function(PipelineStep, PipelineStepAction)? onStepAction;
  final void Function(PipelineStep, int)? onReorderStep;

  @override
  State<PipelineStepList> createState() => _PipelineStepListState();
}

class _PipelineStepListState extends State<PipelineStepList> {
  final _scroll = ScrollController();
  final _targetFocus = FocusNode(debugLabel: 'New pipeline step');
  String? _focusedId;

  @override
  void initState() {
    super.initState();
    _scheduleFocus();
  }

  @override
  void didUpdateWidget(covariant PipelineStepList oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.focusStepId != oldWidget.focusStepId ||
        (widget.steps.isNotEmpty &&
            oldWidget.steps.isNotEmpty &&
            widget.steps.last.id != oldWidget.steps.last.id)) {
      _scheduleFocus();
    }
  }

  void _scheduleFocus([int attempts = 0]) {
    final target = widget.focusStepId;
    if (target == null ||
        target == _focusedId ||
        !widget.steps.any((step) => step.id == target)) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || widget.focusStepId != target) return;
      final targetContext = _targetFocus.context;
      if (targetContext != null) {
        Scrollable.ensureVisible(targetContext);
        _targetFocus.requestFocus();
        _focusedId = target;
      } else if (_scroll.hasClients && attempts < 5) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
        _scheduleFocus(attempts + 1);
      }
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    _targetFocus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ReorderableListView.builder(
      scrollController: _scroll,
      itemCount: widget.steps.length,
      buildDefaultDragHandles: false,
      onReorderItem: (oldIndex, newIndex) {
        if (oldIndex != newIndex) {
          widget.onReorderStep?.call(widget.steps[oldIndex], newIndex);
        }
      },
      itemBuilder: (context, index) {
        final step = widget.steps[index];
        final request = widget.requests[step.requestId];
        final count = widget.issueCounts[step.id] ?? 0;
        final urlOverridden = step.overrides.any((item) {
          final target = item['target'];
          return target is Map && target['kind'] == 'url';
        });
        return CallbackShortcuts(
          key: ValueKey(step.id),
          bindings: {
            if (widget.onStepAction != null) ...{
              const SingleActivator(
                LogicalKeyboardKey.f2,
                includeRepeats: false,
              ): () =>
                  widget.onStepAction!(step, PipelineStepAction.rename),
              const SingleActivator(
                LogicalKeyboardKey.delete,
                includeRepeats: false,
              ): () =>
                  widget.onStepAction!(step, PipelineStepAction.remove),
            },
            const SingleActivator(LogicalKeyboardKey.arrowUp, alt: true): () {
              if (index > 0) {
                widget.onStepAction?.call(step, PipelineStepAction.moveUp);
              }
            },
            const SingleActivator(LogicalKeyboardKey.arrowDown, alt: true): () {
              if (index < widget.steps.length - 1) {
                widget.onStepAction?.call(step, PipelineStepAction.moveDown);
              }
            },
          },
          child: ListTile(
            focusNode: step.id == widget.focusStepId ? _targetFocus : null,
            selected: step.id == widget.selectedStepId,
            onTap: () => widget.onSelectStep(step),
            leading: ReorderableDragStartListener(
              index: index,
              enabled: widget.onReorderStep != null,
              child: Tooltip(
                message: 'Drag to reorder; Alt+Up or Alt+Down',
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(Icons.drag_indicator),
                    Text('${index + 1}'.padLeft(2, '0')),
                  ],
                ),
              ),
            ),
            title: Text(
              step.name,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
            subtitle: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (request != null)
                  Row(
                    children: [
                      MethodPill(method: request.draft.method.label),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          urlOverridden
                              ? 'URL overridden'
                              : const PipelineRequestDiagnosticsBuilder()
                                    .savedDestination(request.draft.url),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  )
                else
                  Text(
                    widget.requestDetailsLoading
                        ? 'Loading request…'
                        : 'Request unavailable',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                if (widget.runSteps[step.id] case final result?)
                  PipelineStepStatusView(result: result)
                else if (!step.enabled)
                  const Text('Disabled'),
              ],
            ),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (count > 0)
                  Tooltip(
                    message:
                        '$count ${count == 1 ? 'issue' : 'issues'} in ${step.name}',
                    child: Icon(
                      Icons.error_outline,
                      color: Theme.of(context).colorScheme.error,
                    ),
                  ),
                PopupMenuButton<PipelineStepAction>(
                  tooltip: 'Actions for step ${step.name}',
                  enabled: widget.onStepAction != null,
                  onSelected: (action) =>
                      widget.onStepAction?.call(step, action),
                  itemBuilder: (_) => [
                    PopupMenuItem(
                      value: PipelineStepAction.moveUp,
                      enabled: index > 0,
                      child: const Text('Move up'),
                    ),
                    PopupMenuItem(
                      value: PipelineStepAction.moveDown,
                      enabled: index < widget.steps.length - 1,
                      child: const Text('Move down'),
                    ),
                    PopupMenuItem(
                      value: PipelineStepAction.toggle,
                      child: Text(step.enabled ? 'Disable' : 'Enable'),
                    ),
                    const PopupMenuItem(
                      value: PipelineStepAction.rename,
                      child: Text('Rename step'),
                    ),
                    const PopupMenuItem(
                      value: PipelineStepAction.timeout,
                      child: Text('Set timeout'),
                    ),
                    const PopupMenuItem(
                      value: PipelineStepAction.duplicate,
                      child: Text('Duplicate step'),
                    ),
                    const PopupMenuItem(
                      value: PipelineStepAction.remove,
                      child: Text('Remove step'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
