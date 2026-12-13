import 'dart:io';

import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_step_list.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

import 'pipeline_frame_profile.dart';

const _request = SavedRequest(
  id: 'r',
  collectionId: 'fixture',
  name: 'Items',
  draft: HttpRequestDraft(url: 'https://example.test/items'),
);

Pipeline _pipeline(Map<String, dynamic> definition) => Pipeline(
  id: 'profile',
  workspaceId: 'fixture',
  name: 'Editor profile',
  formatVersion: 1,
  revision: 1,
  definition: definition,
);

Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  final definition = ValueNotifier(
    PipelineDefinition([
      for (var i = 0; i < 100; i++)
        PipelineStep(
          id: 'step$i',
          name: 'Step ${i + 1}',
          requestId: _request.id,
          overrides: [
            if (i > 1)
              {
                'target': {'kind': 'header', 'key': 'X-Item'},
                'operation': 'set',
                'value': {
                  'kind': 'template',
                  'text': '{{steps.step${i - 1}.response.body.id}}',
                },
              },
          ],
        ),
    ]),
  );
  var pipeline = _pipeline(definition.value.toJson());
  final editor = PipelineStepEditor();
  void reorder(PipelineStep step, int index) {
    final moved = editor.move(pipeline, step.id, index).valueOrNull;
    if (moved == null) throw StateError('Reorder failed');
    pipeline = _pipeline(moved);
    final next = PipelineDefinition.fromPipeline(pipeline);
    final issues = const PipelinePreflight().validate(
      next,
      availableRequestIds: {_request.id},
      environmentKeys: {},
      requestDrafts: {_request.id: _request.draft},
      environmentValues: const {},
    );
    if (issues.isNotEmpty || next.steps[index].id != step.id) {
      throw StateError('Unexpected step order or preflight issues');
    }
    definition.value = next;
  }

  const light = bool.fromEnvironment('PIPELINE_PROFILE_LIGHT');
  runApp(
    MaterialApp(
      theme: light ? AppTheme.light : AppTheme.dark,
      home: Scaffold(
        body: Center(
          child: SizedBox(
            width: 500,
            child: ValueListenableBuilder(
              valueListenable: definition,
              builder: (context, current, _) => PipelineStepList(
                steps: current.steps,
                selectedStepId: 'step0',
                focusStepId: null,
                runSteps: const {},
                requests: {_request.id: _request},
                requestDetailsLoading: false,
                issueCounts: const {},
                onSelectStep: (_) {},
                onStepAction: (_, _) {},
                onReorderStep: reorder,
              ),
            ),
          ),
        ),
      ),
    ),
  );
  final edits = <int>[];
  final report = await profileFrames(() async {
    for (var i = 0; i < 100; i++) {
      final timer = Stopwatch()..start();
      // Move the independent step so all downstream references stay valid.
      reorder(definition.value.steps[i.isEven ? 0 : 99], i.isEven ? 99 : 0);
      edits.add(timer.elapsedMicroseconds);
      await binding.endOfFrame;
    }
  });
  edits.sort();
  await writeProfile({
    ...report,
    'edits': edits.length,
    'p95EditUs': edits[94],
    'maxEditUs': edits.last,
  });
  exit(0);
}
