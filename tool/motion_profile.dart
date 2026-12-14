import 'dart:io';

import 'package:flutter/material.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';
import 'package:api_caffeine/modules/requests/requests.dart';
import 'package:api_caffeine/modules/requests/widgets/response_result_view.dart';

import 'pipeline_frame_profile.dart';

/// Exercise a real response editor during layout changes and route transitions.
/// Runs entirely offline. Use MOTION_PROFILE_REDUCED=1 for an instant control.
Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  final navigator = GlobalKey<NavigatorState>();
  final open = ValueNotifier(true);
  final reduced = Platform.environment['MOTION_PROFILE_REDUCED'] == '1';
  final body = List.filled(16384, '0123456789abcdef' * 4).join('\n');
  final response = HttpResponseResult(
    statusCode: 200,
    headers: const {},
    body: body,
    sizeBytes: body.length,
    duration: const Duration(milliseconds: 42),
  );
  runApp(
    MaterialApp(
      navigatorKey: navigator,
      theme: reduced ? AppTheme.reducedDark : AppTheme.dark,
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(disableAnimations: reduced),
        child: child!,
      ),
      home: Scaffold(
        body: Row(
          children: [
            ValueListenableBuilder(
              valueListenable: open,
              builder: (_, visible, _) => MotionExpansion(
                open: visible,
                axis: Axis.horizontal,
                builder: (_) => SizedBox(
                  width: 280,
                  child: ListView.builder(
                    itemCount: 1000,
                    itemBuilder: (_, i) =>
                        ListTile(title: Text('Collection $i')),
                  ),
                ),
              ),
            ),
            Expanded(child: ResponseResultView(response: response)),
          ],
        ),
      ),
    ),
  );
  await binding.waitUntilFirstFrameRasterized;
  await Future<void>.delayed(const Duration(seconds: 1));
  Future<void> settle() async {
    await binding.endOfFrame;
    for (var i = 0; i < 120 && binding.transientCallbackCount > 0; i++) {
      await binding.endOfFrame;
    }
  }

  final sidebar = await profileFrames(() async {
    for (var i = 0; i < 10; i++) {
      open.value = !open.value;
      await settle();
    }
  });
  final routes = await profileFrames(() async {
    for (var i = 0; i < 5; i++) {
      final route = MaterialPageRoute<void>(
        builder: (_) => Scaffold(body: ResponseResultView(response: response)),
      );
      navigator.currentState!.push(route);
      await settle();
      navigator.currentState!.pop();
      await route.completed;
      await settle();
    }
  });
  await writeProfile({
    'reduced': reduced,
    'sidebar': sidebar,
    'routes': routes,
  });
  exit(0);
}
