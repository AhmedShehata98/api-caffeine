import 'package:flutter/material.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_diagnostics_view.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertions.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_assertion_summary.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_run_status.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class PipelineExecutionConsole extends StatefulWidget {
  const PipelineExecutionConsole({
    required this.controller,
    required this.definition,
    required this.onInspectStep,
    super.key,
  });
  final PipelineRunController controller;
  final PipelineDefinition definition;
  final ValueChanged<PipelineStep> onInspectStep;

  @override
  State<PipelineExecutionConsole> createState() =>
      _PipelineExecutionConsoleState();
}

class _PipelineExecutionConsoleState extends State<PipelineExecutionConsole> {
  bool _expanded = false;
  bool _seenFailure = false;
  int? _runId;
  String? _selectedStepId;

  @override
  void initState() {
    super.initState();
    _syncRun();
  }

  @override
  void didUpdateWidget(covariant PipelineExecutionConsole oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncRun();
  }

  void _syncRun() {
    final run = widget.controller;
    if (_runId != run.runId) {
      _runId = run.runId;
      _seenFailure = false;
      _selectedStepId = null;
    }
    final failed =
        run.failure != null ||
        run.steps.values.any(
          (step) => step.status == PipelineStepStatus.failed,
        );
    if (failed && !_seenFailure) {
      _seenFailure = true;
      if (!run.consoleCollapsedDuringRun) _expanded = true;
    }
  }

  void _toggle() {
    setState(() {
      _expanded = !_expanded;
      if (!_expanded) widget.controller.rememberConsoleCollapsed();
    });
  }

  @override
  Widget build(BuildContext context) {
    final run = widget.controller;
    final steps = run.steps;
    final available = widget.definition.steps
        .where((step) => steps.containsKey(step.id))
        .toList();
    final selected =
        available.where((step) => step.id == _selectedStepId).firstOrNull ??
        available
            .where(
              (step) => steps[step.id]?.status == PipelineStepStatus.failed,
            )
            .firstOrNull ??
        available
            .where(
              (step) => steps[step.id]?.status == PipelineStepStatus.running,
            )
            .firstOrNull ??
        available
            .where(
              (step) => steps[step.id]?.status == PipelineStepStatus.cancelled,
            )
            .firstOrNull ??
        available.firstOrNull;
    final scheme = Theme.of(context).colorScheme;
    return Container(
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: scheme.outlineVariant)),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(
            expanded: _expanded,
            child: ListTile(
              dense: true,
              title: const Text(
                'Execution console · session only',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              trailing: Icon(
                _expanded ? Icons.expand_less : Icons.expand_more,
              ),
              onTap: _toggle,
            ),
          ),
          if (_expanded)
            SizedBox(
              height: 190,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.lg,
                  0,
                  AppSpacing.lg,
                  AppSpacing.sm,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _summary(steps.values),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (run.pipelineRevision case final revision?)
                      if (run.running)
                        _LiveRunTime(controller: run, revision: revision)
                      else
                        Text(
                          'Revision $revision · ${run.elapsed.inMilliseconds} ms elapsed',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                    if (run.failure case final failure?)
                      Text(
                        failure.message,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    if (selected != null) ...[
                      Row(
                        children: [
                          Expanded(
                            child: DropdownButton<String>(
                              isExpanded: true,
                              value: selected.id,
                              items: [
                                for (final step in available)
                                  DropdownMenuItem(
                                    value: step.id,
                                    child: Text(
                                      step.name,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                              ],
                              onChanged: (id) =>
                                  setState(() => _selectedStepId = id),
                            ),
                          ),
                          TextButton(
                            onPressed: () => widget.onInspectStep(selected),
                            child: const Text('Inspect step'),
                          ),
                        ],
                      ),
                      Expanded(
                        child: _StepDetails(result: steps[selected.id]!),
                      ),
                    ] else
                      const Text('No step results available.'),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  String _summary(Iterable<PipelineStepResult> steps) {
    int count(PipelineStepStatus status) =>
        steps.where((step) => step.status == status).length;
    final cancelled = count(PipelineStepStatus.cancelled);
    return '${count(PipelineStepStatus.passed)} passed · ${count(PipelineStepStatus.failed)} failed · ${count(PipelineStepStatus.skipped)} skipped · ${count(PipelineStepStatus.disabled)} disabled'
        '${cancelled == 0 ? '' : ' · $cancelled cancelled'}';
  }
}

class _LiveRunTime extends StatefulWidget {
  const _LiveRunTime({required this.controller, required this.revision});

  final PipelineRunController controller;
  final int revision;

  @override
  State<_LiveRunTime> createState() => _LiveRunTimeState();
}

class _LiveRunTimeState extends State<_LiveRunTime> {
  final _ticks = Stream<void>.periodic(const Duration(seconds: 1));

  @override
  Widget build(BuildContext context) => StreamBuilder<void>(
    stream: _ticks,
    builder: (context, _) => Text(
      'Revision ${widget.revision} · ${widget.controller.elapsed.inSeconds} s elapsed',
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    ),
  );
}

class _StepDetails extends StatelessWidget {
  const _StepDetails({required this.result});
  final PipelineStepResult result;
  static const _maxDisplayUnits = 16000;

  @override
  Widget build(BuildContext context) {
    final preview = result.responsePreview;
    var end = preview == null || preview.text.length <= _maxDisplayUnits
        ? preview?.text.length ?? 0
        : _maxDisplayUnits;
    if (preview != null &&
        end > 0 &&
        end < preview.text.length &&
        preview.text.codeUnitAt(end - 1) >= 0xd800 &&
        preview.text.codeUnitAt(end - 1) <= 0xdbff) {
      end--;
    }
    return ListView(
      children: [
        PipelineStepStatusView(result: result),
        if (result.failure case final failure?)
          Text('Failure: ${_failureLabel(failure)}'),
        if (result.httpStatus case final status?) Text('HTTP $status'),
        if (result.schema case final schema?) ...[
          const SizedBox(height: AppSpacing.sm),
          Text('Schema: ${_schemaLabel(schema.status)}'),
          if (schema.incomplete)
            const Text('Schema validation was incomplete.'),
        ],
        if (result.request case final request?) ...[
          const SizedBox(height: AppSpacing.sm),
          PipelineRequestDiagnosticsView(request: request),
        ],
        if (result.assertions.isNotEmpty) ...[
          const SizedBox(height: AppSpacing.sm),
          const Text('Assertions'),
          for (var index = 0; index < result.assertions.length; index++)
            _AssertionDetails(
              index: index + 1,
              summary: result.assertions[index],
            ),
          if (result.assertionsTruncated)
            const Text('Additional assertion results omitted.'),
        ],
        if (preview != null) ...[
          const SizedBox(height: AppSpacing.sm),
          const Text('Response preview (redacted where detected)'),
          if (preview.truncated || end < preview.text.length)
            const Text('Preview truncated.'),
          SelectableText(preview.text.substring(0, end)),
        ],
      ],
    );
  }

  String _failureLabel(PipelineFailureKind failure) => switch (failure) {
    PipelineFailureKind.binding => 'Invalid or missing binding',
    PipelineFailureKind.unauthorized => 'Request inaccessible',
    PipelineFailureKind.timeout => 'Timeout',
    PipelineFailureKind.transport => 'Transport error',
    PipelineFailureKind.httpStatus => 'HTTP status',
    PipelineFailureKind.assertion => 'Assertion failed',
    PipelineFailureKind.schema => 'Schema validation failed',
    PipelineFailureKind.resourceLimit => 'Resource limit',
    PipelineFailureKind.internal => 'Internal error',
  };

  String _schemaLabel(SchemaTestStatus status) => switch (status) {
    SchemaTestStatus.checking => 'Checking',
    SchemaTestStatus.passed => 'Passed',
    SchemaTestStatus.failed => 'Failed',
    SchemaTestStatus.skipped => 'Skipped',
    SchemaTestStatus.invalidSchema => 'Invalid schema',
    SchemaTestStatus.invalidResponse => 'Invalid response',
    SchemaTestStatus.incomplete => 'Incomplete',
  };
}

class _AssertionDetails extends StatelessWidget {
  const _AssertionDetails({required this.index, required this.summary});
  final int index;
  final PipelineAssertionSummary summary;

  @override
  Widget build(BuildContext context) {
    final status = switch (summary.status) {
      PipelineAssertionStatus.passed => 'Passed',
      PipelineAssertionStatus.failed => 'Failed',
      PipelineAssertionStatus.missingValue => 'Value missing',
      PipelineAssertionStatus.invalidResponse => 'Invalid response',
      PipelineAssertionStatus.invalidAssertion => 'Invalid assertion',
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('$index. ${summary.isStatus ? 'Status' : 'JSON body'}: $status'),
        Text('Expected: ${summary.expected ?? '[hidden]'}'),
        Text('Actual: ${summary.actual ?? '[hidden]'}'),
      ],
    );
  }
}
