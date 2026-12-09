import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/utils/names.dart';
import 'package:api_caffeine/core/ui/theme/app_spacing.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:api_caffeine/core/ui/widgets/failure_snackbar.dart';
import 'package:api_caffeine/core/ui/widgets/method_pill.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_collection_launch.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_request_launch.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_providers.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_preflight_provider.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_draft_controller.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_request_diagnostics.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_request_picker.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_create_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_target_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_step_inspector.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_preflight_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_run_status.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_execution_console.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_override_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_body_override_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_assertion_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_sensitive_paths_dialog.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_text_edit_dialog.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_body_override.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/workspaces/workspaces.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/settings/settings.dart';

class PipelinesScreen extends ConsumerStatefulWidget {
  const PipelinesScreen({
    this.initialCollection,
    this.initialRequest,
    super.key,
  });
  final PipelineCollectionLaunch? initialCollection;
  final PipelineRequestLaunch? initialRequest;

  @override
  ConsumerState<PipelinesScreen> createState() => _PipelinesScreenState();
}

class _PipelinesScreenState extends ConsumerState<PipelinesScreen> {
  String? _selectedId;
  String? _selectedStepId;
  String? _focusStepId;
  bool _busy = false;
  final _inspectorKeys = {
    for (final target in PipelinePreflightTarget.values) target: GlobalKey(),
  };

  void _selectPreflightIssue(
    PipelineStep step,
    PipelinePreflightTarget? target,
  ) {
    setState(() => _selectedStepId = step.id);
    if (target == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _selectedStepId != step.id) return;
      final section = _inspectorKeys[target]?.currentContext;
      if (section != null) Scrollable.ensureVisible(section, alignment: 0.1);
    });
  }

  @override
  void initState() {
    super.initState();
    _openCollection(widget.initialCollection);
    _openRequest(widget.initialRequest);
  }

  @override
  void didUpdateWidget(covariant PipelinesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialCollection != oldWidget.initialCollection) {
      _openCollection(widget.initialCollection);
    }
    if (widget.initialRequest != oldWidget.initialRequest) {
      _openRequest(widget.initialRequest);
    }
  }

  void _openCollection(PipelineCollectionLaunch? launch) {
    if (launch == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _create(launch: launch);
    });
  }

  void _openRequest(PipelineRequestLaunch? launch) {
    if (launch == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _choosePipelineForRequest(launch);
    });
  }

  Future<void> _choosePipelineForRequest(PipelineRequestLaunch launch) async {
    if (_busy) return;
    if (ref.read(pipelineRunControllerProvider).running) {
      showFailureSnackBar(
        context,
        const ValidationFailure(
          'Stop the current run before editing a pipeline.',
        ),
      );
      return;
    }
    setState(() => _busy = true);
    var createNew = false;
    try {
      final workspace = await ref.read(currentWorkspaceProvider.future);
      if (!mounted) return;
      if (workspace.id != launch.workspaceId) {
        showFailureSnackBar(
          context,
          const ValidationFailure('Workspace changed. Try again.'),
        );
        return;
      }
      final choice = await showDialog<({bool createNew, Pipeline? pipeline})>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineTargetDialog(
          add: (pipeline) => _addLaunchedRequest(launch, pipeline),
        ),
      );
      if (!mounted || choice == null) return;
      createNew = choice.createNew;
      if (choice.pipeline case final pipeline?) {
        final current = await ref.read(currentWorkspaceProvider.future);
        if (!mounted || current.id != launch.workspaceId) return;
        final run = ref.read(pipelineRunControllerProvider);
        if (!run.running && run.pipelineId == pipeline.id) run.clear();
        setState(() {
          _selectedId = pipeline.id;
          _selectedStepId = null;
          _focusStepId = PipelineDefinition.fromPipeline(pipeline)
              .steps
              .last
              .id;
        });
      }
    } on Failure catch (failure) {
      if (mounted) showFailureSnackBar(context, failure);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    if (mounted && createNew) {
      await _create(
        launch: PipelineCollectionLaunch(
          workspaceId: launch.workspaceId,
          collectionId: launch.collectionId,
        ),
        initialRequestId: launch.requestId,
      );
    }
  }

  Future<Result<Pipeline>> _addLaunchedRequest(
    PipelineRequestLaunch launch,
    Pipeline pipeline,
  ) async {
    final draft = ref.read(pipelineDraftRegistryProvider).forPipeline(pipeline);
    if (draft.dirty || draft.saving) {
      return const Result.failure(
        StorageFailure('Save pipeline changes before adding a request.'),
      );
    }
    if (pipeline.workspaceId != launch.workspaceId ||
        ref.read(pipelineRunControllerProvider).running) {
      return const Result.failure(
        ValidationFailure('Pipeline is unavailable in this workspace.'),
      );
    }
    final access = ref.read(pipelineWorkspaceAccessProvider);
    final available = await access.collectionRequests(
      launch.workspaceId,
      launch.collectionId,
    );
    if (available case Err(:final failure)) return Result.failure(failure);
    if (!mounted) return const Result.failure(StorageFailure('Screen closed.'));
    final request = available.valueOrNull!
        .where((item) => item.id == launch.requestId)
        .firstOrNull;
    if (request == null) {
      return const Result.failure(
        ValidationFailure('Request is missing or inaccessible.'),
      );
    }
    final snapshot = await access.snapshot(
      pipeline,
      requireCurrentRevision: true,
    );
    if (snapshot case Err(:final failure)) return Result.failure(failure);
    if (!snapshot.valueOrNull!.requests.containsKey(launch.requestId)) {
      return const Result.failure(
        ValidationFailure('Request is missing or inaccessible.'),
      );
    }
    if (!mounted) return const Result.failure(StorageFailure('Screen closed.'));
    final current = await ref.read(currentWorkspaceProvider.future);
    if (!mounted ||
        current.id != launch.workspaceId ||
        ref.read(pipelineRunControllerProvider).running) {
      return const Result.failure(
        StorageFailure('Workspace or run state changed. Try again.'),
      );
    }
    final definition = PipelineStepEditor().add(
      snapshot.valueOrNull!.pipeline,
      request,
    );
    if (definition case Err(:final failure)) return Result.failure(failure);
    return ref
        .read(pipelinesProvider.notifier)
        .save(
          pipeline: snapshot.valueOrNull!.pipeline,
          name: pipeline.name,
          definition: definition.valueOrNull!,
        );
  }

  Future<void> _run(Pipeline pipeline, PipelineRunController controller) async {
    if (_busy || controller.running) return;
    final draft = ref.read(pipelineDraftRegistryProvider).forPipeline(pipeline);
    if (draft.dirty || draft.saving) {
      showFailureSnackBar(
        context,
        const StorageFailure('Save pipeline changes before running.'),
      );
      return;
    }
    pipeline = draft.committed;
    setState(() => _busy = true);
    try {
      final environmentId = ref.read(activeEnvironmentIdProvider);
      var productionConfirmed = false;
      if (environmentId != null) {
        final environments = await ref.read(environmentsProvider.future);
        if (!mounted) return;
        final environment = environments
            .where(
              (candidate) =>
                  candidate.id == environmentId &&
                  candidate.workspaceId == pipeline.workspaceId,
            )
            .firstOrNull;
        if (environment == null) {
          showFailureSnackBar(
            context,
            const ValidationFailure('Environment is missing or inaccessible.'),
          );
          return;
        }
        if (environment.isProduction) {
          productionConfirmed = await showConfirmDialog(
            context,
            title: 'Run in production?',
            message:
                'Run "${pipeline.name}" using "${environment.name}"? Requests may change real data.',
            confirmLabel: 'Run pipeline',
          );
          if (!productionConfirmed || !mounted) return;
        }
      }
      final workspace = await ref.read(currentWorkspaceProvider.future);
      if (!mounted) return;
      if (workspace.id != pipeline.workspaceId ||
          _selectedId != pipeline.id ||
          ref.read(activeEnvironmentIdProvider) != environmentId) {
        showFailureSnackBar(
          context,
          const ValidationFailure(
            'Workspace or environment changed. Try again.',
          ),
        );
        return;
      }
      unawaited(
        controller.run(
          pipeline: pipeline,
          environmentId: environmentId,
          productionConfirmed: productionConfirmed,
          defaultTimeout: Duration(
            seconds: ref.read(settingsProvider).timeoutSeconds,
          ),
        ),
      );
    } on Failure catch (failure) {
      if (mounted) showFailureSnackBar(context, failure);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _create({
    PipelineCollectionLaunch? launch,
    String? initialRequestId,
  }) async {
    if (_busy) return;
    if (ref.read(pipelineRunControllerProvider).running) {
      showFailureSnackBar(
        context,
        const ValidationFailure(
          'Stop the current run before creating a pipeline.',
        ),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final workspace = await ref.read(currentWorkspaceProvider.future);
      if (!mounted) return;
      if (launch != null && launch.workspaceId != workspace.id) {
        showFailureSnackBar(
          context,
          const ValidationFailure('Workspace changed. Try again.'),
        );
        return;
      }
      final created = await showDialog<Pipeline>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineCreateDialog(
          initialCollectionId: launch?.collectionId,
          initialRequestId: initialRequestId,
          create: (name, collectionId, requestIds) async {
            final current = await ref.read(currentWorkspaceProvider.future);
            if (!mounted || current.id != workspace.id) {
              return const Result.failure(
                StorageFailure(
                  'Workspace changed. Close this dialog and try again.',
                ),
              );
            }
            final notifier = ref.read(pipelinesProvider.notifier);
            return collectionId == null
                ? notifier.create(name)
                : notifier.createFromCollection(
                    name: name,
                    workspaceId: workspace.id,
                    collectionId: collectionId,
                    requestIds: requestIds,
                  );
          },
        ),
      );
      if (!mounted || created == null) return;
      final current = await ref.read(currentWorkspaceProvider.future);
      if (!mounted || current.id != workspace.id) return;
      setState(() {
        _selectedId = created.id;
        _selectedStepId = null;
        _focusStepId = null;
      });
    } on Failure catch (failure) {
      if (mounted) showFailureSnackBar(context, failure);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _rename(Pipeline pipeline) async {
    if (_busy || !_canMutatePipeline(pipeline)) return;
    setState(() => _busy = true);
    try {
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineTextEditDialog(
          title: 'Rename pipeline',
          confirmLabel: 'Rename',
          label: 'Pipeline name',
          initialValue: pipeline.name,
          save: (name) => _savePipelineName(pipeline, name),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<Result<void>> _savePipelineName(
    Pipeline pipeline,
    String input,
  ) async {
    final valid = validateName(input, label: 'Pipeline name');
    if (valid.failure case final failure?) return Result.failure(failure);
    if (valid.name == pipeline.name) return const Result.success(null);
    final workspace = await ref.read(currentWorkspaceProvider.future);
    if (!mounted || workspace.id != pipeline.workspaceId) {
      return const Result.failure(
        StorageFailure('Workspace changed. Close this dialog and try again.'),
      );
    }
    final saved = await ref
        .read(pipelinesProvider.notifier)
        .save(
          pipeline: pipeline,
          name: valid.name!,
          definition: pipeline.definition,
        );
    if (saved case Err(:final failure)) return Result.failure(failure);
    if (!mounted) return const Result.success(null);
    final current = ref.read(currentWorkspaceProvider).value;
    if (current?.id == pipeline.workspaceId) {
      final run = ref.read(pipelineRunControllerProvider);
      if (!run.running && run.pipelineId == pipeline.id) run.clear();
      setState(() {
        if (_selectedId != pipeline.id) {
          _selectedStepId = null;
          _focusStepId = null;
        }
        _selectedId = pipeline.id;
      });
    }
    return const Result.success(null);
  }

  Future<void> _duplicate(Pipeline pipeline) async {
    if (!_canMutatePipeline(pipeline)) return;
    await _mutate(
      () => ref.read(pipelinesProvider.notifier).duplicate(pipeline),
    );
  }

  Future<void> _editOverride(
    Pipeline pipeline,
    PipelineStep step,
    Map<String, dynamic>? existing,
    PipelineOverrideEditorKind kind,
  ) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineOverrideDialog(
          pipelineId: pipeline.id,
          existing: existing,
          definition: PipelineDefinition.fromPipeline(pipeline),
          stepId: step.id,
          kind: kind,
          save: (override) => _saveOverride(pipeline, step, override, kind),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<Result<void>> _saveOverride(
    Pipeline pipeline,
    PipelineStep step,
    Map<String, dynamic> override,
    PipelineOverrideEditorKind kind,
  ) {
    final editor = PipelineStepEditor();
    final definition = switch (kind) {
      PipelineOverrideEditorKind.header => editor.setHeaderOverride(
        pipeline,
        step.id,
        override,
      ),
      PipelineOverrideEditorKind.query => editor.setQueryOverride(
        pipeline,
        step.id,
        override,
      ),
      PipelineOverrideEditorKind.url => editor.setUrlOverride(
        pipeline,
        step.id,
        override,
      ),
    };
    return _saveDefinition(pipeline, definition);
  }

  Future<Result<void>> _saveDefinition(
    Pipeline pipeline,
    Result<Map<String, dynamic>> definition,
  ) async {
    final workspace = await ref.read(currentWorkspaceProvider.future);
    if (!mounted ||
        workspace.id != pipeline.workspaceId ||
        _selectedId != pipeline.id) {
      return const Result.failure(
        StorageFailure('Workspace changed. Close this dialog and try again.'),
      );
    }
    if (definition case Err(:final failure)) return Result.failure(failure);
    final draft = ref.read(pipelineDraftRegistryProvider).forPipeline(pipeline);
    if (draft.dirty ||
        draft.saving ||
        draft.committed.revision != pipeline.revision) {
      return const Result.failure(
        StorageFailure('Pipeline changed. Close this dialog and try again.'),
      );
    }
    draft.edit(name: pipeline.name, definition: definition.valueOrNull!);
    final saved = await draft.flush();
    if (saved case Err(:final failure)) {
      // The editor retains its own input for retry or cancellation.
      draft.discard();
      return Result.failure(failure);
    }
    if (mounted) {
      final run = ref.read(pipelineRunControllerProvider);
      if (!run.running && run.pipelineId == pipeline.id) run.clear();
    }
    return const Result.success(null);
  }

  Future<void> _editBody(
    Pipeline pipeline,
    PipelineStep step,
    Map<String, dynamic>? existing,
    BodyType bodyType,
  ) async {
    if (_busy) return;
    if (existing != null &&
        existing['operation'] == 'set' &&
        const PipelineBodyOverride().editable(existing, bodyType) == null) {
      showFailureSnackBar(
        context,
        const ValidationFailure(
          'This body override cannot be edited safely. Reset it to continue.',
        ),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineBodyOverrideDialog(
          pipelineId: pipeline.id,
          definition: PipelineDefinition.fromPipeline(pipeline),
          stepId: step.id,
          bodyType: bodyType,
          existing: existing,
          save: (override) => _saveBody(pipeline, step, bodyType, override),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _editAssertion(
    Pipeline pipeline,
    PipelineStep step,
    Map<String, dynamic>? existing,
  ) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineAssertionDialog(
          existing: existing,
          save: (assertion) => _saveDefinition(
            pipeline,
            PipelineStepEditor().saveAssertion(pipeline, step.id, assertion),
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _editSensitivePaths(Pipeline pipeline, PipelineStep step) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineSensitivePathsDialog(
          paths: step.sensitivePaths,
          save: (paths) => _saveDefinition(
            pipeline,
            PipelineStepEditor().setSensitivePaths(pipeline, step.id, paths),
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _removeAssertion(Pipeline pipeline, PipelineStep step, String id) {
    _queueDefinition(
      pipeline,
      PipelineStepEditor().removeAssertion(pipeline, step.id, id),
    );
  }

  Future<Result<void>> _saveBody(
    Pipeline pipeline,
    PipelineStep step,
    BodyType bodyType,
    Map<String, dynamic> override,
  ) async {
    final snapshot = await ref
        .read(pipelineWorkspaceAccessProvider)
        .snapshot(pipeline, requireCurrentRevision: true);
    if (snapshot case Err(:final failure)) return Result.failure(failure);
    if (!mounted) return const Result.failure(StorageFailure('Screen closed.'));
    final request = snapshot.valueOrNull!.requests[step.requestId];
    if (request == null || request.body.type != bodyType) {
      return const Result.failure(
        StorageFailure(
          'The saved request changed or is inaccessible. Close this dialog and try again.',
        ),
      );
    }
    return _saveDefinition(
      pipeline,
      PipelineStepEditor().setBodyOverride(pipeline, step.id, override),
    );
  }

  void _resetBody(Pipeline pipeline, PipelineStep step) {
    final definition = PipelineStepEditor().resetBodyOverride(
      pipeline,
      step.id,
    );
    _queueDefinition(pipeline, definition);
  }

  void _resetOverride(
    Pipeline pipeline,
    PipelineStep step,
    String name,
    PipelineOverrideEditorKind kind,
  ) {
    final editor = PipelineStepEditor();
    final definition = switch (kind) {
      PipelineOverrideEditorKind.header => editor.resetHeaderOverride(
        pipeline,
        step.id,
        name,
      ),
      PipelineOverrideEditorKind.query => editor.resetQueryOverride(
        pipeline,
        step.id,
        name,
      ),
      PipelineOverrideEditorKind.url => editor.resetUrlOverride(
        pipeline,
        step.id,
      ),
    };
    _queueDefinition(pipeline, definition);
  }

  Future<void> _editStep(
    Pipeline pipeline,
    PipelineStep step,
    _StepAction action,
  ) async {
    final editor = PipelineStepEditor();
    if (action == _StepAction.rename || action == _StepAction.timeout) {
      if (_busy) return;
      setState(() => _busy = true);
      try {
        await showDialog<void>(
          context: context,
          barrierDismissible: false,
          builder: (_) => PipelineTextEditDialog(
            title: action == _StepAction.rename
                ? 'Rename step'
                : 'Step timeout',
            confirmLabel: action == _StepAction.rename ? 'Rename' : 'Save',
            label: action == _StepAction.rename
                ? 'Step name'
                : 'Milliseconds (blank uses default)',
            initialValue: action == _StepAction.rename
                ? step.name
                : step.timeoutMs?.toString() ?? '',
            save: (text) async {
              final input = text.trim();
              final timeout = int.tryParse(input);
              if (action == _StepAction.timeout &&
                  input.isNotEmpty &&
                  timeout == null) {
                return const Result.failure(
                  ValidationFailure('Enter a whole number of milliseconds.'),
                );
              }
              final change = action == _StepAction.rename
                  ? editor.rename(pipeline, step.id, text)
                  : editor.setTimeout(pipeline, step.id, timeout);
              return _saveDefinition(pipeline, change);
            },
          ),
        );
      } finally {
        if (mounted) setState(() => _busy = false);
      }
      return;
    }
    if (action == _StepAction.remove && !await _confirmRemove(pipeline, step)) {
      return;
    }
    if (!mounted) return;
    final steps = PipelineDefinition.fromPipeline(pipeline).steps;
    final index = steps.indexWhere((candidate) => candidate.id == step.id);
    final change = switch (action) {
      _StepAction.moveUp => editor.move(pipeline, step.id, index - 1),
      _StepAction.moveDown => editor.move(pipeline, step.id, index + 1),
      _StepAction.rename || _StepAction.timeout => throw StateError(
        'Text actions are handled above.',
      ),
      _StepAction.toggle => editor.setEnabled(pipeline, step.id, !step.enabled),
      _StepAction.duplicate => editor.duplicate(pipeline, step.id),
      _StepAction.remove => editor.remove(pipeline, step.id),
    };
    _queueDefinition(pipeline, change);
  }

  void _queueDefinition(
    Pipeline pipeline,
    Result<Map<String, dynamic>> change,
  ) {
    if (_busy || _selectedId != pipeline.id) return;
    if (change case Err(:final failure)) {
      showFailureSnackBar(context, failure);
      return;
    }
    final workspace = ref.read(currentWorkspaceProvider).value;
    final draft = ref.read(pipelineDraftRegistryProvider).forPipeline(pipeline);
    if (workspace?.id != pipeline.workspaceId ||
        draft.dirty ||
        draft.saving ||
        draft.committed.revision != pipeline.revision) {
      showFailureSnackBar(
        context,
        const StorageFailure('Workspace or draft changed. Try again.'),
      );
      return;
    }
    final run = ref.read(pipelineRunControllerProvider);
    if (!run.running && run.pipelineId == pipeline.id) run.clear();
    draft.edit(name: pipeline.name, definition: change.valueOrNull!);
  }

  Future<bool> _confirmRemove(Pipeline pipeline, PipelineStep step) async {
    final dependents = PipelineStepEditor().dependents(pipeline, step.id);
    if (dependents case Err(:final failure)) {
      showFailureSnackBar(context, failure);
      return false;
    }
    final ids = (dependents as Success<List<String>>).value.toSet();
    final names = PipelineDefinition.fromPipeline(pipeline).steps
        .where((candidate) => ids.contains(candidate.id))
        .map((candidate) => candidate.name)
        .join(', ');
    final warning = names.isEmpty
        ? ''
        : '\n\nDependent steps: $names. Their bindings must be repaired.';
    return showConfirmDialog(
      context,
      title: 'Remove step',
      message:
          'Remove "${step.name}"? The original request remains intact.$warning',
      confirmLabel: 'Remove',
      destructive: true,
    );
  }

  void _reorderStep(
    PipelineDraftController draft,
    PipelineStep step,
    int index,
  ) {
    final run = ref.read(pipelineRunControllerProvider);
    if (_busy ||
        run.running ||
        _selectedId != draft.committed.id ||
        ref.read(currentWorkspaceProvider).value?.id !=
            draft.committed.workspaceId) {
      return;
    }
    final pipeline = draft.visible;
    final change = PipelineStepEditor().move(pipeline, step.id, index);
    if (change case Err(:final failure)) {
      showFailureSnackBar(context, failure);
      return;
    }
    if (!run.running && run.pipelineId == pipeline.id) run.clear();
    draft.edit(name: pipeline.name, definition: change.valueOrNull!);
  }

  Future<void> _chooseRequest(Pipeline pipeline, {PipelineStep? step}) async {
    if (_busy) return;
    setState(() => _busy = true);
    String? addedStepId;
    try {
      final request = await showDialog<SavedRequest>(
        context: context,
        barrierDismissible: false,
        builder: (_) => PipelineRequestPicker(
          save: (request) async {
            if (step != null && step.requestId == request.id) {
              return const Result.success(null);
            }
            if (step != null) {
              final confirmed = await showConfirmDialog(
                context,
                title: 'Replace request',
                message:
                    'Replace the request for "${step.name}"? The step keeps its overrides and tests. Review them for the new request.',
                confirmLabel: 'Replace',
              );
              if (!confirmed || !mounted) return null;
            }
            final workspace = await ref.read(currentWorkspaceProvider.future);
            if (!mounted || workspace.id != pipeline.workspaceId) {
              return const Result.failure(
                StorageFailure('Workspace changed. Try again.'),
              );
            }
            final access = await ref
                .read(pipelineWorkspaceAccessProvider)
                .authorize(pipeline, request.id);
            if (access case Err(:final failure)) return Result.failure(failure);
            if (!mounted) {
              return const Result.failure(StorageFailure('Screen closed.'));
            }
            final editor = PipelineStepEditor();
            final definition = step == null
                ? editor.add(pipeline, request)
                : editor.replaceRequest(pipeline, step.id, request);
            final saved = await _saveDefinition(pipeline, definition);
            if (step == null && saved.isSuccess) {
              final steps = definition.valueOrNull!['steps'] as List;
              addedStepId = (steps.last as Map)['id'] as String;
            }
            return saved;
          },
        ),
      );
      if (mounted &&
          request != null &&
          addedStepId != null &&
          _selectedId == pipeline.id) {
        setState(() {
          _selectedStepId = null;
          _focusStepId = addedStepId;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _mutate(Future<Result<Pipeline>> Function() operation) async {
    setState(() => _busy = true);
    try {
      final result = await operation();
      if (!mounted) return;
      switch (result) {
        case Success(:final value):
          final run = ref.read(pipelineRunControllerProvider);
          if (!run.running && run.pipelineId == value.id) run.clear();
          setState(() {
            if (_selectedId != value.id) {
              _selectedStepId = null;
              _focusStepId = null;
            }
            _selectedId = value.id;
          });
        case Err(:final failure):
          showFailureSnackBar(context, failure);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete(Pipeline pipeline) async {
    if (!_canMutatePipeline(pipeline)) return;
    final confirmed = await showConfirmDialog(
      context,
      title: 'Delete pipeline',
      message: 'Delete "${pipeline.name}"? Original requests remain intact.',
      confirmLabel: 'Delete',
      destructive: true,
    );
    if (!confirmed || !mounted || !_canMutatePipeline(pipeline)) return;
    setState(() => _busy = true);
    try {
      final result = await ref
          .read(pipelinesProvider.notifier)
          .delete(pipeline);
      if (!mounted) return;
      switch (result) {
        case Success():
          final run = ref.read(pipelineRunControllerProvider);
          if (!run.running && run.pipelineId == pipeline.id) run.clear();
          if (_selectedId == pipeline.id) setState(() => _selectedId = null);
        case Err(:final failure):
          showFailureSnackBar(context, failure);
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  bool _canMutatePipeline(Pipeline pipeline) {
    if (!ref.read(pipelineDraftRegistryProvider).hasPending(pipeline)) {
      return true;
    }
    showFailureSnackBar(
      context,
      const StorageFailure('Save or discard pipeline changes first.'),
    );
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final run = ref.watch(pipelineRunControllerProvider);
    final drafts = ref.watch(pipelineDraftRegistryProvider);
    return ListenableBuilder(
      listenable: Listenable.merge([run, drafts]),
      builder: (context, _) {
        final locked = _busy || run.running;
        return ref
            .watch(pipelinesProvider)
            .when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (error, _) => Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      error is Failure
                          ? error.message
                          : 'Could not load pipelines.',
                    ),
                    const SizedBox(height: AppSpacing.md),
                    OutlinedButton(
                      onPressed: () => ref.invalidate(pipelinesProvider),
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
              data: (pipelines) {
                final committed = pipelines
                    .where((p) => p.id == _selectedId)
                    .firstOrNull;
                final draft = committed == null
                    ? null
                    : drafts.forPipeline(committed);
                final selected = draft?.visible;
                final editLocked =
                    locked ||
                    (draft?.dirty ?? false) ||
                    (draft?.saving ?? false);
                return Row(
                  children: [
                    _PipelineList(
                      pipelines: pipelines,
                      selectedId: selected?.id,
                      busy: editLocked,
                      hasPending: drafts.hasPending,
                      allowSelection: !_busy,
                      onCreate: _create,
                      onSelect: (pipeline) => setState(() {
                        if (_selectedId != pipeline.id) {
                          _selectedStepId = null;
                          _focusStepId = null;
                        }
                        _selectedId = pipeline.id;
                      }),
                      onRename: _rename,
                      onDuplicate: _duplicate,
                      onDelete: _delete,
                    ),
                    Expanded(
                      child: _PipelineOverview(
                        pipeline: selected,
                        draft: draft,
                        onCreate: editLocked ? null : _create,
                        onAddStep: editLocked || selected == null
                            ? null
                            : () => _chooseRequest(selected),
                        onStepAction: editLocked || selected == null
                            ? null
                            : (step, action) =>
                                  _editStep(selected, step, action),
                        onReorderStep: locked || draft == null
                            ? null
                            : (step, index) => _reorderStep(draft, step, index),
                        selectedStepId: _selectedStepId,
                        focusStepId: _focusStepId,
                        inspectorKeys: _inspectorKeys,
                        onSelectPreflightIssue: _selectPreflightIssue,
                        onSelectStep: (step) =>
                            setState(() => _selectedStepId = step?.id),
                        onReplace: editLocked || selected == null
                            ? null
                            : (step) => _chooseRequest(selected, step: step),
                        onEditHeader: editLocked || selected == null
                            ? null
                            : (step, existing) => _editOverride(
                                selected,
                                step,
                                existing,
                                PipelineOverrideEditorKind.header,
                              ),
                        onResetHeader: editLocked || selected == null
                            ? null
                            : (step, name) => _resetOverride(
                                selected,
                                step,
                                name,
                                PipelineOverrideEditorKind.header,
                              ),
                        onEditQuery: editLocked || selected == null
                            ? null
                            : (step, existing) => _editOverride(
                                selected,
                                step,
                                existing,
                                PipelineOverrideEditorKind.query,
                              ),
                        onResetQuery: editLocked || selected == null
                            ? null
                            : (step, name) => _resetOverride(
                                selected,
                                step,
                                name,
                                PipelineOverrideEditorKind.query,
                              ),
                        onEditUrl: editLocked || selected == null
                            ? null
                            : (step, existing) => _editOverride(
                                selected,
                                step,
                                existing,
                                PipelineOverrideEditorKind.url,
                              ),
                        onResetUrl: editLocked || selected == null
                            ? null
                            : (step) => _resetOverride(
                                selected,
                                step,
                                '',
                                PipelineOverrideEditorKind.url,
                              ),
                        onEditBody: editLocked || selected == null
                            ? null
                            : (step, existing, type) =>
                                  _editBody(selected, step, existing, type),
                        onResetBody: editLocked || selected == null
                            ? null
                            : (step) => _resetBody(selected, step),
                        onEditAssertion: editLocked || selected == null
                            ? null
                            : (step, assertion) =>
                                  _editAssertion(selected, step, assertion),
                        onRemoveAssertion: editLocked || selected == null
                            ? null
                            : (step, id) =>
                                  _removeAssertion(selected, step, id),
                        onEditSensitivePaths: editLocked || selected == null
                            ? null
                            : (step) => _editSensitivePaths(selected, step),
                        run: run,
                        onRun: editLocked || selected == null
                            ? null
                            : () => _run(selected, run),
                      ),
                    ),
                  ],
                );
              },
            );
      },
    );
  }
}

enum _PipelineAction { rename, duplicate, delete }

enum _StepAction {
  moveUp,
  moveDown,
  rename,
  timeout,
  toggle,
  duplicate,
  remove,
}

class _PipelineList extends StatelessWidget {
  const _PipelineList({
    required this.pipelines,
    required this.selectedId,
    required this.busy,
    required this.hasPending,
    required this.allowSelection,
    required this.onCreate,
    required this.onSelect,
    required this.onRename,
    required this.onDuplicate,
    required this.onDelete,
  });

  final List<Pipeline> pipelines;
  final String? selectedId;
  final bool busy;
  final bool Function(Pipeline) hasPending;
  final bool allowSelection;
  final VoidCallback onCreate;
  final ValueChanged<Pipeline> onSelect;
  final ValueChanged<Pipeline> onRename;
  final ValueChanged<Pipeline> onDuplicate;
  final ValueChanged<Pipeline> onDelete;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(
      width: 280,
      decoration: BoxDecoration(
        color: scheme.surfaceContainer,
        border: Border(right: BorderSide(color: scheme.outlineVariant)),
      ),
      child: Material(
        type: MaterialType.transparency,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.all(AppSpacing.md),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Pipelines',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  IconButton(
                    tooltip: 'Create pipeline',
                    onPressed: busy ? null : onCreate,
                    icon: const Icon(Icons.add),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView.builder(
                itemCount: pipelines.length,
                itemBuilder: (context, index) {
                  final pipeline = pipelines[index];
                  return ListTile(
                    selected: pipeline.id == selectedId,
                    leading: const Icon(Icons.alt_route_outlined),
                    title: Text(
                      pipeline.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    onTap: allowSelection ? () => onSelect(pipeline) : null,
                    trailing: PopupMenuButton<_PipelineAction>(
                      tooltip: 'Actions for ${pipeline.name}',
                      enabled: !busy && !hasPending(pipeline),
                      onSelected: (action) => switch (action) {
                        _PipelineAction.rename => onRename(pipeline),
                        _PipelineAction.duplicate => onDuplicate(pipeline),
                        _PipelineAction.delete => onDelete(pipeline),
                      },
                      itemBuilder: (_) => const [
                        PopupMenuItem(
                          value: _PipelineAction.rename,
                          child: Text('Rename'),
                        ),
                        PopupMenuItem(
                          value: _PipelineAction.duplicate,
                          child: Text('Duplicate'),
                        ),
                        PopupMenuItem(
                          value: _PipelineAction.delete,
                          child: Text('Delete'),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PipelineOverview extends ConsumerWidget {
  const _PipelineOverview({
    required this.pipeline,
    required this.draft,
    required this.onCreate,
    required this.onAddStep,
    required this.onStepAction,
    required this.onReorderStep,
    required this.selectedStepId,
    required this.focusStepId,
    required this.inspectorKeys,
    required this.onSelectPreflightIssue,
    required this.onSelectStep,
    required this.onReplace,
    required this.onEditHeader,
    required this.onResetHeader,
    required this.onEditQuery,
    required this.onResetQuery,
    required this.onEditUrl,
    required this.onResetUrl,
    required this.onEditBody,
    required this.onResetBody,
    required this.onEditAssertion,
    required this.onRemoveAssertion,
    required this.onEditSensitivePaths,
    required this.run,
    required this.onRun,
  });
  final Pipeline? pipeline;
  final PipelineDraftController? draft;
  final VoidCallback? onCreate;
  final VoidCallback? onAddStep;
  final void Function(PipelineStep, _StepAction)? onStepAction;
  final void Function(PipelineStep, int)? onReorderStep;
  final String? selectedStepId;
  final String? focusStepId;
  final Map<PipelinePreflightTarget, GlobalKey> inspectorKeys;
  final void Function(PipelineStep, PipelinePreflightTarget?)
  onSelectPreflightIssue;
  final ValueChanged<PipelineStep?> onSelectStep;
  final ValueChanged<PipelineStep>? onReplace;
  final void Function(PipelineStep, Map<String, dynamic>?)? onEditHeader;
  final void Function(PipelineStep, String)? onResetHeader;
  final void Function(PipelineStep, Map<String, dynamic>?)? onEditQuery;
  final void Function(PipelineStep, String)? onResetQuery;
  final void Function(PipelineStep, Map<String, dynamic>?)? onEditUrl;
  final ValueChanged<PipelineStep>? onResetUrl;
  final void Function(PipelineStep, Map<String, dynamic>?, BodyType)?
  onEditBody;
  final ValueChanged<PipelineStep>? onResetBody;
  final void Function(PipelineStep, Map<String, dynamic>?)? onEditAssertion;
  final void Function(PipelineStep, String)? onRemoveAssertion;
  final ValueChanged<PipelineStep>? onEditSensitivePaths;
  final PipelineRunController run;
  final VoidCallback? onRun;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final current = pipeline;
    if (current == null) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.alt_route_outlined,
              size: 42,
              color: Theme.of(context).colorScheme.primary,
            ),
            const SizedBox(height: AppSpacing.md),
            Text(
              'Connect your requests',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            const Text('Create a pipeline to organize a sequence of requests.'),
            const SizedBox(height: AppSpacing.lg),
            FilledButton.icon(
              onPressed: onCreate,
              icon: const Icon(Icons.add),
              label: const Text('Create pipeline'),
            ),
          ],
        ),
      );
    }
    final PipelineDefinition definition;
    try {
      definition = PipelineDefinition.fromPipeline(current);
    } on FormatException {
      return const Center(
        child: Text('This pipeline has an unsupported or invalid definition.'),
      );
    }
    final preflight = ref.watch(pipelinePreflightProvider(current));
    final requests = ref.watch(savedRequestsProvider);
    final requestsById = {
      for (final request
          in (!requests.isLoading && !requests.hasError
              ? requests.value ?? <SavedRequest>[]
              : <SavedRequest>[]))
        request.id: request,
    };
    final issueCounts = <String, int>{};
    for (final issue
        in (!preflight.isLoading && !preflight.hasError
            ? preflight.value ?? <PipelinePreflightIssue>[]
            : <PipelinePreflightIssue>[])) {
      if (issue.stepId case final id?) {
        issueCounts.update(id, (count) => count + 1, ifAbsent: () => 1);
      }
    }
    final selectedStep = definition.steps
        .where((step) => step.id == selectedStepId)
        .firstOrNull;
    final runSteps = run.pipelineId == current.id
        ? run.steps
        : const <String, PipelineStepResult>{};
    final canRun =
        !preflight.isLoading &&
        !preflight.hasError &&
        (preflight.value?.isEmpty ?? false) &&
        onRun != null;
    bool textIsFocused() {
      final focused = FocusManager.instance.primaryFocus?.context;
      return focused?.widget is EditableText ||
          focused?.findAncestorWidgetOfExactType<EditableText>() != null;
    }

    return CallbackShortcuts(
      bindings: {
        if (selectedStep != null)
          const SingleActivator(LogicalKeyboardKey.escape): () {
            if (!textIsFocused()) onSelectStep(null);
          },
        const SingleActivator(LogicalKeyboardKey.enter, control: true): () {
          if (canRun && !textIsFocused()) onRun!();
        },
        const SingleActivator(LogicalKeyboardKey.keyS, control: true): () {
          if (!textIsFocused() &&
              draft != null &&
              draft!.dirty &&
              !draft!.saving) {
            unawaited(draft!.flush());
          }
        },
      },
      child: Focus(
        autofocus: true,
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      current.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                  ),
                  if (run.running && run.pipelineId == current.id)
                    OutlinedButton.icon(
                      onPressed: run.stopping ? null : run.cancel,
                      icon: const Icon(Icons.stop),
                      label: Text(run.stopping ? 'Stopping' : 'Stop'),
                    )
                  else
                    Tooltip(
                      message: 'Run pipeline (Ctrl+Enter)',
                      child: FilledButton.icon(
                        onPressed: canRun ? onRun : null,
                        icon: const Icon(Icons.play_arrow),
                        label: const Text('Run pipeline'),
                      ),
                    ),
                ],
              ),
              if (draft case final activeDraft?)
                if (activeDraft.failure case final failure?)
                  Row(
                    children: [
                      Expanded(
                        child: Semantics(
                          container: true,
                          liveRegion: true,
                          child: Text(
                            'Save failed: ${failure.message}',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                      TextButton(
                        onPressed: activeDraft.saving
                            ? null
                            : () => activeDraft.flush(),
                        child: const Text('Retry save'),
                      ),
                      TextButton(
                        onPressed: activeDraft.saving
                            ? null
                            : () {
                                activeDraft.discard();
                                ref.invalidate(pipelinesProvider);
                              },
                        child: const Text('Discard'),
                      ),
                    ],
                  )
                else
                  Semantics(
                    container: true,
                    liveRegion: true,
                    child: Text(
                      activeDraft.saving
                          ? 'Saving…'
                          : activeDraft.dirty
                          ? 'Unsaved changes'
                          : 'Saved',
                    ),
                  ),
              if (run.pipelineId == current.id)
                PipelineRunStatusView(controller: run),
              const SizedBox(height: AppSpacing.lg),
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Steps',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  TextButton.icon(
                    onPressed: () => showDialog<void>(
                      context: context,
                      builder: (_) => PipelinePreflightDialog(
                        pipeline: current,
                        onSelectStep: onSelectPreflightIssue,
                      ),
                    ),
                    icon: const Icon(Icons.fact_check_outlined),
                    label: const Text('Check pipeline'),
                  ),
                  OutlinedButton.icon(
                    onPressed: onAddStep,
                    icon: const Icon(Icons.add),
                    label: const Text('Add step'),
                  ),
                ],
              ),
              Semantics(
                container: true,
                liveRegion: true,
                child: switch (preflight) {
                  AsyncLoading() => const Text('Checking pipeline…'),
                  AsyncError() => const Text(
                    'Pipeline check unavailable. Open Check pipeline to retry.',
                  ),
                  AsyncData(:final value) when value.isNotEmpty => Text(
                    '${value.length} ${value.length == 1 ? 'issue' : 'issues'}',
                  ),
                  _ => const SizedBox.shrink(),
                },
              ),
              const SizedBox(height: AppSpacing.md),
              if (definition.steps.isEmpty)
                const Text('This pipeline has no steps yet.')
              else
                Expanded(
                  child: LayoutBuilder(
                    builder: (context, constraints) {
                      if (selectedStep != null && constraints.maxWidth < 600) {
                        return PipelineStepInspector(
                          workspaceId: current.workspaceId,
                          step: selectedStep,
                          lastRequest: runSteps[selectedStep.id]?.request,
                          sectionKeys: inspectorKeys,
                          onClose: () => onSelectStep(null),
                          onReplace: onReplace == null
                              ? null
                              : () => onReplace!(selectedStep),
                          onEditHeader: onEditHeader == null
                              ? null
                              : (header) => onEditHeader!(selectedStep, header),
                          onResetHeader: onResetHeader == null
                              ? null
                              : (name) => onResetHeader!(selectedStep, name),
                          onEditQuery: onEditQuery == null
                              ? null
                              : (query) => onEditQuery!(selectedStep, query),
                          onResetQuery: onResetQuery == null
                              ? null
                              : (name) => onResetQuery!(selectedStep, name),
                          onEditUrl: onEditUrl == null
                              ? null
                              : (override) =>
                                    onEditUrl!(selectedStep, override),
                          onResetUrl: onResetUrl == null
                              ? null
                              : () => onResetUrl!(selectedStep),
                          onEditBody: onEditBody == null
                              ? null
                              : (override, type) =>
                                    onEditBody!(selectedStep, override, type),
                          onResetBody: onResetBody == null
                              ? null
                              : () => onResetBody!(selectedStep),
                          onEditAssertion: onEditAssertion == null
                              ? null
                              : (assertion) =>
                                    onEditAssertion!(selectedStep, assertion),
                          onRemoveAssertion: onRemoveAssertion == null
                              ? null
                              : (id) => onRemoveAssertion!(selectedStep, id),
                          onEditSensitivePaths: onEditSensitivePaths == null
                              ? null
                              : () => onEditSensitivePaths!(selectedStep),
                        );
                      }
                      return Row(
                        children: [
                          Expanded(
                            child: _PipelineStepList(
                              key: ValueKey(current.id),
                              steps: definition.steps,
                              selectedStepId: selectedStep?.id,
                              focusStepId: focusStepId,
                              runSteps: runSteps,
                              requests: requestsById,
                              requestDetailsLoading: requests.isLoading,
                              issueCounts: issueCounts,
                              onSelectStep: onSelectStep,
                              onStepAction: onStepAction,
                              onReorderStep: onReorderStep,
                            ),
                          ),
                          if (selectedStep != null)
                            SizedBox(
                              width: 280,
                              child: PipelineStepInspector(
                                workspaceId: current.workspaceId,
                                step: selectedStep,
                                lastRequest: runSteps[selectedStep.id]?.request,
                                sectionKeys: inspectorKeys,
                                onClose: () => onSelectStep(null),
                                onReplace: onReplace == null
                                    ? null
                                    : () => onReplace!(selectedStep),
                                onEditHeader: onEditHeader == null
                                    ? null
                                    : (header) =>
                                          onEditHeader!(selectedStep, header),
                                onResetHeader: onResetHeader == null
                                    ? null
                                    : (name) =>
                                          onResetHeader!(selectedStep, name),
                                onEditQuery: onEditQuery == null
                                    ? null
                                    : (query) =>
                                          onEditQuery!(selectedStep, query),
                                onResetQuery: onResetQuery == null
                                    ? null
                                    : (name) =>
                                          onResetQuery!(selectedStep, name),
                                onEditUrl: onEditUrl == null
                                    ? null
                                    : (override) =>
                                          onEditUrl!(selectedStep, override),
                                onResetUrl: onResetUrl == null
                                    ? null
                                    : () => onResetUrl!(selectedStep),
                                onEditBody: onEditBody == null
                                    ? null
                                    : (override, type) => onEditBody!(
                                        selectedStep,
                                        override,
                                        type,
                                      ),
                                onResetBody: onResetBody == null
                                    ? null
                                    : () => onResetBody!(selectedStep),
                                onEditAssertion: onEditAssertion == null
                                    ? null
                                    : (assertion) => onEditAssertion!(
                                        selectedStep,
                                        assertion,
                                      ),
                                onRemoveAssertion: onRemoveAssertion == null
                                    ? null
                                    : (id) =>
                                          onRemoveAssertion!(selectedStep, id),
                                onEditSensitivePaths:
                                    onEditSensitivePaths == null
                                    ? null
                                    : () => onEditSensitivePaths!(selectedStep),
                              ),
                            ),
                        ],
                      );
                    },
                  ),
                ),
              if (run.pipelineId == current.id)
                PipelineExecutionConsole(
                  controller: run,
                  definition: definition,
                  onInspectStep: onSelectStep,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PipelineStepList extends StatefulWidget {
  const _PipelineStepList({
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
  final void Function(PipelineStep, _StepAction)? onStepAction;
  final void Function(PipelineStep, int)? onReorderStep;

  @override
  State<_PipelineStepList> createState() => _PipelineStepListState();
}

class _PipelineStepListState extends State<_PipelineStepList> {
  final _scroll = ScrollController();
  final _targetFocus = FocusNode(debugLabel: 'New pipeline step');
  String? _focusedId;

  @override
  void initState() {
    super.initState();
    _scheduleFocus();
  }

  @override
  void didUpdateWidget(covariant _PipelineStepList oldWidget) {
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
            const SingleActivator(LogicalKeyboardKey.arrowUp, alt: true): () {
              if (index > 0) {
                widget.onStepAction?.call(step, _StepAction.moveUp);
              }
            },
            const SingleActivator(LogicalKeyboardKey.arrowDown, alt: true): () {
              if (index < widget.steps.length - 1) {
                widget.onStepAction?.call(step, _StepAction.moveDown);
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
                PopupMenuButton<_StepAction>(
                  tooltip: 'Actions for step ${step.name}',
                  enabled: widget.onStepAction != null,
                  onSelected: (action) =>
                      widget.onStepAction?.call(step, action),
                  itemBuilder: (_) => [
                    PopupMenuItem(
                      value: _StepAction.moveUp,
                      enabled: index > 0,
                      child: const Text('Move up'),
                    ),
                    PopupMenuItem(
                      value: _StepAction.moveDown,
                      enabled: index < widget.steps.length - 1,
                      child: const Text('Move down'),
                    ),
                    PopupMenuItem(
                      value: _StepAction.toggle,
                      child: Text(step.enabled ? 'Disable' : 'Enable'),
                    ),
                    const PopupMenuItem(
                      value: _StepAction.rename,
                      child: Text('Rename step'),
                    ),
                    const PopupMenuItem(
                      value: _StepAction.timeout,
                      child: Text('Set timeout'),
                    ),
                    const PopupMenuItem(
                      value: _StepAction.duplicate,
                      child: Text('Duplicate step'),
                    ),
                    const PopupMenuItem(
                      value: _StepAction.remove,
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
