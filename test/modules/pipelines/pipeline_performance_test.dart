import 'dart:convert';

import 'package:api_caffeine/modules/pipelines/models/pipeline.dart';
import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_preflight.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_response_redactor.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_step_editor.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('measures a 100-step reorder and preflight pass', () {
    final pipeline = Pipeline(
      id: 'p',
      workspaceId: 'w',
      name: 'Benchmark',
      formatVersion: 1,
      revision: 1,
      definition: PipelineDefinition([
        for (var index = 0; index < 100; index++)
          PipelineStep(
            id: 'step$index',
            name: 'Step $index',
            requestId: 'r',
            overrides: [
              if (index > 1)
                {
                  'target': {'kind': 'header', 'key': 'X-Item'},
                  'operation': 'set',
                  'value': {
                    'kind': 'template',
                    'text': '{{steps.step${index - 1}.response.body.id}}',
                  },
                },
            ],
          ),
      ]).toJson(),
    );
    final editor = PipelineStepEditor();
    _measure('100-step reorder + preflight', () {
      final moved = editor.move(pipeline, 'step0', 99).valueOrNull!;
      final definition = PipelineDefinition.fromPipeline(
        Pipeline(
          id: pipeline.id,
          workspaceId: pipeline.workspaceId,
          name: pipeline.name,
          formatVersion: pipeline.formatVersion,
          revision: pipeline.revision,
          definition: moved,
        ),
      );
      expect(definition.steps.last.id, 'step0');
      expect(
        const PipelinePreflight().validate(
          definition,
          availableRequestIds: {'r'},
          environmentKeys: {},
          requestDrafts: const {
            'r': HttpRequestDraft(url: 'https://example.test'),
          },
          environmentValues: const {},
        ),
        isEmpty,
      );
    });
  });

  for (final size in [8192, 262144, 1048576]) {
    test('measures redaction of a $size-character JSON value', () {
      final body = jsonEncode({
        'token': 'benchmark-secret',
        'data': 'x' * size,
      });
      _measure('${body.length}-byte JSON preview', () {
        final preview = const PipelineResponseRedactor().redact(
          body: body,
          validUtf8: true,
          sensitive: false,
          sensitivePaths: const [],
          secretValues: const {},
          maxBytes: 4096,
        );
        expect(preview.truncated, isTrue);
        expect(preview.text.length, lessThanOrEqualTo(4096));
        expect(preview.text, isNot(contains('benchmark-secret')));
      });
    });
  }
}

// Report timings without brittle assertions tied to hardware or CI load.
void _measure(String label, void Function() operation) {
  for (var index = 0; index < 5; index++) {
    operation();
  }
  final samples = <int>[];
  for (var index = 0; index < 25; index++) {
    final timer = Stopwatch()..start();
    operation();
    samples.add(timer.elapsedMicroseconds);
  }
  samples.sort();
  // ignore: avoid_print
  print('$label median ${samples[12]} µs, p95 ${samples[23]} µs');
}
