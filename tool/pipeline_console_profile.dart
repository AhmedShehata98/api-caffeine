import 'dart:convert';
import 'dart:io';
import 'dart:ui' show FrameTiming, ImageByteFormat;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderRepaintBoundary;
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/modules/pipelines/pipelines.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_execution_console.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  final definition = PipelineDefinition([
    for (var i = 0; i < 100; i++)
      PipelineStep(id: 'step$i', name: 'Step ${i + 1}', requestId: 'fixture'),
  ]);
  final controller = PipelineRunController(_FixtureExecution());
  final captureKey = GlobalKey();
  const light = bool.fromEnvironment('PIPELINE_PROFILE_LIGHT');
  final theme = light ? AppTheme.light : AppTheme.dark;
  runApp(
    MaterialApp(
      theme: theme,
      home: Scaffold(
        body: Align(
          alignment: Alignment.bottomCenter,
          child: RepaintBoundary(
            key: captureKey,
            child: ListenableBuilder(
              listenable: controller,
              builder: (context, _) => ColoredBox(
                color: theme.scaffoldBackgroundColor,
                child: PipelineExecutionConsole(
                  controller: controller,
                  definition: definition,
                  onInspectStep: (_) {},
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  await binding.endOfFrame;
  final frames = <FrameTiming>[];
  void collect(List<FrameTiming> timings) {
    frames.addAll(timings);
  }

  binding.addTimingsCallback(collect);
  await controller.run(
    pipeline: Pipeline(
      id: 'profile',
      workspaceId: 'fixture',
      name: 'Console profile',
      formatVersion: 1,
      revision: 1,
      definition: definition.toJson(),
    ),
    environmentId: null,
    productionConfirmed: false,
    defaultTimeout: const Duration(seconds: 5),
  );
  await binding.endOfFrame;
  await Future<void>.delayed(const Duration(seconds: 2));
  binding.removeTimingsCallback(collect);
  if (frames.isEmpty) throw StateError('No desktop frames were reported.');
  int p95(Duration Function(FrameTiming) phase) {
    final samples = frames.map((frame) => phase(frame).inMicroseconds).toList()
      ..sort();
    return samples[(samples.length * .95).ceil() - 1];
  }

  final maxSpan = frames
      .map((frame) => frame.totalSpan)
      .reduce((longest, next) => next > longest ? next : longest);
  final report = {
    'platform': Platform.operatingSystem,
    'frames': frames.length,
    'p95FrameSpanUs': p95((frame) => frame.totalSpan),
    'p95BuildUs': p95((frame) => frame.buildDuration),
    'p95RasterUs': p95((frame) => frame.rasterDuration),
    'maxFrameSpanUs': maxSpan.inMicroseconds,
  };
  const output = String.fromEnvironment('PIPELINE_PROFILE_OUTPUT');
  if (output.isNotEmpty) await File(output).writeAsString(jsonEncode(report));
  const screenshot = String.fromEnvironment('PIPELINE_PROFILE_SCREENSHOT');
  if (screenshot.isNotEmpty) {
    final boundary =
        captureKey.currentContext!.findRenderObject()! as RenderRepaintBoundary;
    final image = await boundary.toImage();
    try {
      final png = await image.toByteData(format: ImageByteFormat.png);
      if (png == null) {
        throw StateError('Could not encode the console capture.');
      }
      await File(screenshot).writeAsBytes(
        png.buffer.asUint8List(png.offsetInBytes, png.lengthInBytes),
      );
    } finally {
      image.dispose();
    }
  }
  stdout.writeln(jsonEncode(report));
  exit(0);
}

class _FixtureExecution implements PipelineExecutionService {
  @override
  Future<Result<PipelineRunResult>> run({
    required Pipeline pipeline,
    required String? environmentId,
    required bool productionConfirmed,
    required Duration defaultTimeout,
    required CancelSignal cancellation,
    void Function(PipelineStepResult)? onStep,
  }) async {
    final results = <PipelineStepResult>[];
    for (final step in PipelineDefinition.fromPipeline(pipeline).steps) {
      final result = PipelineStepResult(
        step.id,
        PipelineStepStatus.failed,
        failure: PipelineFailureKind.assertion,
        responsePreview: PipelineResponsePreview('x' * 16000, truncated: true),
      );
      results.add(result);
      onStep?.call(result);
      await WidgetsBinding.instance.endOfFrame;
    }
    return Result.success(PipelineRunResult(PipelineRunStatus.failed, results));
  }
}
