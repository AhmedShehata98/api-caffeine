import 'dart:ui' show FrameTiming;

import 'package:flutter_test/flutter_test.dart';

import '../../tool/pipeline_frame_profile.dart';

FrameTiming _frame(int number, int span) => FrameTiming(
  frameNumber: number,
  vsyncStart: 0,
  buildStart: 100,
  buildFinish: 400,
  rasterStart: 600,
  rasterFinish: span,
  rasterFinishWallTime: span,
);

void main() {
  test('separates startup from updates delivered in the same batch', () {
    final report = summarizeFrames([
      _frame(7, 98000),
      _frame(8, 16667),
      _frame(9, 16666),
      _frame(10, 20000),
      _frame(11, 5000),
    ], startupFrame: 7);

    expect(report['frames'], 4);
    expect(report['maxFrameSpanUs'], 20000);
    expect(report['p95FrameSpanUs'], 20000);
    expect(report['over60HzBudget'], 2);
    expect(report['over60HzStageBudget'], 1);
    expect(report['over120HzStageBudget'], 3);
    expect(report['p50BuildUs'], 300);
    expect(report['p99RasterUs'], 19400);
    expect(report['startupPeak'], containsPair('spanUs', 98000));
    expect(report['firstUpdate'], containsPair('frame', 8));
    expect(report['laterPeak'], {
      'frame': 10,
      'spanUs': 20000,
      'vsyncOverheadUs': 100,
      'buildUs': 300,
      'buildToRasterUs': 200,
      'rasterUs': 19400,
    });
  });

  test('keeps a first-update spike in the maximum and computes p95', () {
    final report = summarizeFrames([
      _frame(1, 50000),
      for (var i = 2; i <= 20; i++) _frame(i, 1000),
    ], startupFrame: 0);
    expect(report['maxFrameSpanUs'], 50000);
    expect(report['p95FrameSpanUs'], 1000);
    expect(report['over60HzBudget'], 1);
    expect(report.containsKey('startupPeak'), isFalse);
  });

  test('rejects a capture with only startup frames', () {
    expect(
      () => summarizeFrames([_frame(1, 1000)], startupFrame: 1),
      throwsStateError,
    );
  });
}
