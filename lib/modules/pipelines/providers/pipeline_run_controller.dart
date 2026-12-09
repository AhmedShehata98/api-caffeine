import 'package:flutter/foundation.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_execution_service.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

/// Keeps only the current session's bounded, redacted execution results.
class PipelineRunController extends ChangeNotifier {
  PipelineRunController(this._execution);

  final PipelineExecutionService _execution;
  CancelSignal? _signal;
  bool _disposed = false;
  String? _pipelineId;
  String? _workspaceId;
  int? _pipelineRevision;
  bool _running = false;
  bool _stopping = false;
  bool _cancelledBeforeStart = false;
  bool _consoleCollapsedDuringRun = false;
  Failure? _failure;
  PipelineRunResult? _result;
  int _runId = 0;
  final _elapsed = Stopwatch();
  Duration get elapsed => _elapsed.elapsed;
  final Map<String, PipelineStepResult> _steps = {};
  String? get pipelineId => _pipelineId;
  String? get workspaceId => _workspaceId;
  int? get pipelineRevision => _pipelineRevision;
  bool get running => _running;
  bool get stopping => _stopping;
  bool get cancelledBeforeStart => _cancelledBeforeStart;
  bool get consoleCollapsedDuringRun => _consoleCollapsedDuringRun;
  Failure? get failure => _failure;
  PipelineRunResult? get result => _result;
  int get runId => _runId;
  Map<String, PipelineStepResult> get steps => Map.unmodifiable(_steps);

  Future<void> run({
    required Pipeline pipeline,
    required String? environmentId,
    required bool productionConfirmed,
    required Duration defaultTimeout,
  }) async {
    if (running) return;
    final signal = CancelSignal();
    _runId++;
    _elapsed
      ..reset()
      ..start();
    _signal = signal;
    _pipelineId = pipeline.id;
    _workspaceId = pipeline.workspaceId;
    _pipelineRevision = pipeline.revision;
    _running = true;
    _stopping = false;
    _cancelledBeforeStart = false;
    _consoleCollapsedDuringRun = false;
    _failure = null;
    _result = null;
    _steps.clear();
    try {
      for (final step in PipelineDefinition.fromPipeline(pipeline).steps) {
        _steps[step.id] = PipelineStepResult(
          step.id,
          step.enabled
              ? PipelineStepStatus.pending
              : PipelineStepStatus.disabled,
        );
      }
      _notify();
      final outcome = await _execution.run(
        pipeline: pipeline,
        environmentId: environmentId,
        productionConfirmed: productionConfirmed,
        defaultTimeout: defaultTimeout,
        cancellation: signal,
        onStep: (step) {
          if (!identical(_signal, signal) || _disposed) return;
          _steps[step.stepId] = step;
          _notify();
        },
      );
      if (!identical(_signal, signal) || _disposed) return;
      switch (outcome) {
        case Success(:final value):
          _result = value;
          for (final step in value.steps) {
            _steps[step.stepId] = step;
          }
        case Err(:final failure):
          if (signal.isCancelled) {
            _cancelledBeforeStart = true;
          } else {
            _failure = failure;
          }
      }
    } on FormatException {
      if (identical(_signal, signal)) {
        _failure = const ValidationFailure('Pipeline definition is invalid.');
      }
    } on Object {
      if (identical(_signal, signal)) {
        _failure = const UnexpectedFailure('Could not run pipeline.');
      }
    } finally {
      if (identical(_signal, signal)) {
        _elapsed.stop();
        _signal = null;
        _running = false;
        _stopping = false;
        _notify();
      }
    }
  }

  void cancel() {
    final signal = _signal;
    if (signal == null || signal.isCancelled) return;
    _stopping = true;
    signal.cancel();
    _notify();
  }

  void rememberConsoleCollapsed() {
    if (running) _consoleCollapsedDuringRun = true;
  }

  void clear() {
    _elapsed
      ..stop()
      ..reset();
    _signal?.cancel();
    _signal = null;
    _pipelineId = null;
    _workspaceId = null;
    _pipelineRevision = null;
    _running = false;
    _stopping = false;
    _cancelledBeforeStart = false;
    _consoleCollapsedDuringRun = false;
    _failure = null;
    _result = null;
    _steps.clear();
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _signal?.cancel();
    _signal = null;
    super.dispose();
  }
}
