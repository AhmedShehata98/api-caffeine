import 'dart:io';
import 'dart:ui' show ImageByteFormat;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderRepaintBoundary;
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/modules/pipelines/pipelines.dart';
import 'package:api_caffeine/modules/pipelines/providers/pipeline_run_controller.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_execution_console.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

import 'pipeline_frame_profile.dart';

Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  final definition = PipelineDefinition([
    for (var i = 0; i < 100; i++)
      PipelineStep(id: 'step$i', name: 'Step ${i + 1}', requestId: 'fixture'),
  ]);
  final preview = Platform.environment['PIPELINE_PROFILE_NO_PREVIEW'] != '1';
  final controller = PipelineRunController(_FixtureExecution(preview));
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
  final report = await profileFrames(() async {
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
  });
  report['previewIncluded'] = preview;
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
  if (Platform.environment['PIPELINE_PROFILE_SCROLL'] == '1') {
    if (!preview) throw StateError('Scrolling requires a preview');
    final scroll = _descendant<Scrollable>(captureKey).state as ScrollableState;
    report['scroll'] = await profileFrames(() async {
      for (var i = 1; i <= 40; i++) {
        scroll.position.jumpTo(i * 16.0);
        await binding.endOfFrame;
      }
    });
    // Fail a fixture that scrolled the wrong surface or missed the preview.
    _descendant<SelectableText>(captureKey);
    scroll.position.jumpTo(0);
    await binding.endOfFrame;
  }
  if (Platform.environment['PIPELINE_PROFILE_MENU'] == '1') {
    final anchor = _descendant<MenuAnchor>(captureKey).widget as MenuAnchor;
    final selector = anchor.controller!;
    report['menu'] = await profileFrames(() async {
      selector.open();
      await binding.endOfFrame;
    });
    if (!selector.isOpen) throw StateError('Step menu did not open');
  }
  await writeProfile(report);
  exit(0);
}

StatefulElement _descendant<T extends StatefulWidget>(GlobalKey key) {
  final matches = <StatefulElement>[];
  void visit(Element element) {
    if (element is StatefulElement && element.widget is T) {
      matches.add(element);
    } else {
      element.visitChildren(visit);
    }
  }

  key.currentContext!.visitChildElements(visit);
  return matches.single;
}

class _FixtureExecution implements PipelineExecutionService {
  _FixtureExecution(this.preview);
  final bool preview;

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
        responsePreview: preview
            ? PipelineResponsePreview('x' * 16000, truncated: true)
            : null,
      );
      results.add(result);
      onStep?.call(result);
      await WidgetsBinding.instance.endOfFrame;
    }
    return Result.success(PipelineRunResult(PipelineRunStatus.failed, results));
  }
}
