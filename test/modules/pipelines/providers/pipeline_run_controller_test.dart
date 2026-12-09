import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_execution_service.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_runner.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

class _Execution implements PipelineExecutionService {
  final pending = Completer<Result<PipelineRunResult>>();
  late CancelSignal signal;
  void Function(PipelineStepResult)? onStep;
  int calls = 0;
  @override
  Future<Result<PipelineRunResult>> run({
    required Pipeline pipeline,
    required String? environmentId,
    required bool productionConfirmed,
    required Duration defaultTimeout,
    required CancelSignal cancellation,
    void Function(PipelineStepResult)? onStep,
  }) {
    calls++;
    signal = cancellation;
    this.onStep = onStep;
    return pending.future;
  }
}

void main() {
  final pipeline = Pipeline(
    id: 'p',
    workspaceId: 'w',
    name: 'P',
    formatVersion: 1,
    revision: 1,
    definition: PipelineDefinition([
      PipelineStep(id: 'first', name: 'First', requestId: 'r'),
      PipelineStep(
        id: 'second',
        name: 'Second',
        requestId: 'r',
        enabled: false,
      ),
    ]).toJson(),
  );

  test('tracks step updates and prevents concurrent runs', () async {
    final execution = _Execution();
    final controller = PipelineRunController(execution);
    addTearDown(controller.dispose);
    final run = controller.run(
      pipeline: pipeline,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 30),
    );
    expect(controller.running, isTrue);
    expect(controller.steps['first']!.status, PipelineStepStatus.pending);
    expect(controller.steps['second']!.status, PipelineStepStatus.disabled);
    await controller.run(
      pipeline: pipeline,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 30),
    );
    expect(execution.calls, 1);
    execution.onStep!(
      const PipelineStepResult('first', PipelineStepStatus.running),
    );
    expect(controller.steps['first']!.status, PipelineStepStatus.running);
    execution.pending.complete(
      Result.success(
        PipelineRunResult(PipelineRunStatus.passed, const [
          PipelineStepResult('first', PipelineStepStatus.passed),
        ]),
      ),
    );
    await run;
    expect(controller.running, isFalse);
    expect(controller.result!.status, PipelineRunStatus.passed);
    expect(controller.steps['first']!.status, PipelineStepStatus.passed);
  });

  test('cancels safely and discards late callbacks after clearing', () async {
    final execution = _Execution();
    final controller = PipelineRunController(execution);
    addTearDown(controller.dispose);
    final run = controller.run(
      pipeline: pipeline,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 30),
    );
    controller.clear();
    expect(execution.signal.isCancelled, isTrue);
    execution.onStep!(
      const PipelineStepResult('first', PipelineStepStatus.running),
    );
    execution.pending.complete(
      const Result.failure(NetworkFailure('Cancelled.')),
    );
    await run;
    expect(controller.pipelineId, isNull);
    expect(controller.steps, isEmpty);
    expect(controller.failure, isNull);
    expect(controller.running, isFalse);
  });

  test('reports cancellation before execution as cancelled', () async {
    final execution = _Execution();
    final controller = PipelineRunController(execution);
    addTearDown(controller.dispose);
    final run = controller.run(
      pipeline: pipeline,
      environmentId: null,
      productionConfirmed: false,
      defaultTimeout: const Duration(seconds: 30),
    );
    controller.cancel();
    expect(controller.stopping, isTrue);
    execution.pending.complete(
      const Result.failure(NetworkFailure('Cancelled.')),
    );
    await run;
    expect(controller.cancelledBeforeStart, isTrue);
    expect(controller.failure, isNull);
  });
}
