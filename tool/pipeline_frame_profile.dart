import 'dart:convert';
import 'dart:io';
import 'dart:ui' show FramePhase, FrameTiming;

import 'package:flutter/widgets.dart';

Future<Map<String, Object>> profileFrames(
  Future<void> Function() exercise,
) async {
  final binding = WidgetsBinding.instance;
  final settled = Platform.environment['PIPELINE_PROFILE_SETTLED'] == '1';
  final frames = <FrameTiming>[];
  void collect(List<FrameTiming> timings) {
    frames.addAll(timings);
  }

  binding.addTimingsCallback(collect);
  late final int startupFrame;
  try {
    // Register before the initial build. Timings can arrive in a later batch.
    await binding.endOfFrame;
    if (settled) {
      await binding.waitUntilFirstFrameRasterized;
      await Future<void>.delayed(const Duration(seconds: 2));
    }
    startupFrame = binding.platformDispatcher.frameData.frameNumber;
    await exercise();
    // Profile mode delivers frame timings in batches.
    await Future<void>.delayed(const Duration(seconds: 2));
  } finally {
    binding.removeTimingsCallback(collect);
  }
  return {
    'startMode': settled ? 'settled' : 'immediate',
    ...summarizeFrames(frames, startupFrame: startupFrame),
  };
}

Map<String, Object> summarizeFrames(
  List<FrameTiming> timings, {
  required int startupFrame,
}) {
  final frames = timings
      .where((frame) => frame.frameNumber > startupFrame)
      .toList();
  if (frames.isEmpty) throw StateError('No desktop frames were reported.');
  int percentile(double fraction, Duration Function(FrameTiming) phase) {
    final samples = frames.map((frame) => phase(frame).inMicroseconds).toList()
      ..sort();
    return samples[(samples.length * fraction).ceil() - 1];
  }

  FrameTiming slowest(FrameTiming a, FrameTiming b) =>
      a.totalSpan >= b.totalSpan ? a : b;
  final startup = timings.where((frame) => frame.frameNumber <= startupFrame);
  final peak = frames.reduce(slowest);
  Map<String, int> phases(FrameTiming frame) => {
    'frame': frame.frameNumber,
    'spanUs': frame.totalSpan.inMicroseconds,
    'vsyncOverheadUs': frame.vsyncOverhead.inMicroseconds,
    'buildUs': frame.buildDuration.inMicroseconds,
    'buildToRasterUs':
        frame.timestampInMicroseconds(FramePhase.rasterStart) -
        frame.timestampInMicroseconds(FramePhase.buildFinish),
    'rasterUs': frame.rasterDuration.inMicroseconds,
  };
  return {
    'platform': Platform.operatingSystem,
    'frames': frames.length,
    for (final n in [50, 95, 99]) ...{
      'p${n}FrameSpanUs': percentile(n / 100, (frame) => frame.totalSpan),
      'p${n}BuildUs': percentile(n / 100, (frame) => frame.buildDuration),
      'p${n}RasterUs': percentile(n / 100, (frame) => frame.rasterDuration),
    },
    for (final hz in [60, 120])
      'over${hz}HzStageBudget': frames
          .where(
            (frame) =>
                frame.buildDuration.inMicroseconds * hz > 1000000 ||
                frame.rasterDuration.inMicroseconds * hz > 1000000,
          )
          .length,
    'maxFrameSpanUs': peak.totalSpan.inMicroseconds,
    if (startup.isNotEmpty) 'startupPeak': phases(startup.reduce(slowest)),
    'firstUpdate': phases(frames.first),
    if (frames.length > 1) 'laterPeak': phases(frames.skip(1).reduce(slowest)),
    'over60HzBudget': frames
        .where((frame) => frame.totalSpan.inMicroseconds * 60 > 1000000)
        .length,
  };
}

Future<void> writeProfile(Map<String, Object> report) async {
  const output = String.fromEnvironment('PIPELINE_PROFILE_OUTPUT');
  if (output.isNotEmpty) await File(output).writeAsString(jsonEncode(report));
  stdout.writeln(jsonEncode(report));
}
