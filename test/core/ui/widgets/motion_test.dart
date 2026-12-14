import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/ui/theme/app_motion.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/core/ui/widgets/motion_reveal.dart';

Widget _host(Widget child, {bool disabled = false, bool accessible = false}) =>
    Directionality(
      textDirection: TextDirection.ltr,
      child: MediaQuery(
        data: MediaQueryData(
          disableAnimations: disabled,
          accessibleNavigation: accessible,
        ),
        child: Align(alignment: Alignment.topLeft, child: child),
      ),
    );

void main() {
  testWidgets(
    'both accessibility signals resolve styles and reveals immediately',
    (tester) async {
      for (final disabled in [true, false]) {
        await tester.pumpWidget(
          _host(
            Builder(
              builder: (context) {
                expect(
                  AppMotion.dialogStyle(context),
                  AnimationStyle.noAnimation,
                );
                expect(
                  AppMotion.snackBarStyle(context),
                  AnimationStyle.noAnimation,
                );
                expect(
                  AppMotion.expansionStyle(context),
                  AnimationStyle.noAnimation,
                );
                expect(
                  AppMotion.duration(context, AppMotion.medium),
                  Duration.zero,
                );
                return const MotionReveal(child: Text('Ready'));
              },
            ),
            disabled: disabled,
            accessible: !disabled,
          ),
        );
        expect(tester.widget<Opacity>(find.byType(Opacity)).opacity, 1);
      }
    },
  );

  testWidgets('reveal reuses child and drops obsolete content immediately', (
    tester,
  ) async {
    var builds = 0;
    Widget reveal(int id) => _host(
      MotionReveal(
        key: ValueKey(id),
        child: Builder(
          builder: (_) {
            builds++;
            return Text('Result $id');
          },
        ),
      ),
    );
    await tester.pumpWidget(reveal(1));
    await tester.pump(const Duration(milliseconds: 70));
    expect(
      tester.widget<Opacity>(find.byType(Opacity)).opacity,
      inExclusiveRange(0, 1),
    );
    expect(builds, 1);
    await tester.pumpWidget(reveal(2));
    expect(find.text('Result 1'), findsNothing);
    await tester.pumpAndSettle();
    expect(builds, 2);
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets(
    'expansion reverses in place, blocks hidden taps and releases child',
    (tester) async {
      var taps = 0;
      Widget pane(bool open, {bool disabled = false}) => _host(
        MotionExpansion(
          open: open,
          builder: (_) => GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => taps++,
            child: const SizedBox.square(dimension: 100),
          ),
        ),
        disabled: disabled,
      );
      double height() => tester.getSize(find.byType(SizeTransition)).height;
      await tester.pumpWidget(pane(false));
      await tester.pumpWidget(pane(true));
      await tester.pump(const Duration(milliseconds: 90));
      final mid = height();
      expect(mid, inExclusiveRange(0, 100));
      await tester.pumpWidget(pane(false));
      expect(height(), closeTo(mid, 0.01));
      await tester.tapAt(const Offset(5, 5));
      expect(taps, 0);
      await tester.pumpWidget(pane(true, disabled: true));
      expect(height(), 100);
      await tester.tapAt(const Offset(5, 5));
      expect(taps, 1);
      await tester.pumpWidget(pane(false, disabled: true));
      expect(find.byType(GestureDetector), findsNothing);
      await tester.pumpAndSettle();
      expect(tester.hasRunningAnimations, isFalse);
    },
  );

  testWidgets('reduced desktop theme skips both route directions', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.reducedLight.copyWith(platform: TargetPlatform.linux),
        home: const Text('Source'),
      ),
    );
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    final route = MaterialPageRoute<void>(
      builder: (_) => const Text('Destination'),
    );
    navigator.push(route);
    await tester.pump();
    expect(route.transitionDuration, Duration.zero);
    expect(route.reverseTransitionDuration, Duration.zero);
    expect(route.animation!.isCompleted, isTrue);
    navigator.pop();
    await tester.pumpAndSettle();
    expect(find.text('Source'), findsOneWidget);
  });

  testWidgets('desktop push and pop preserve the destination during motion', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.dark.copyWith(platform: TargetPlatform.windows),
        home: const Text('Source'),
      ),
    );
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    navigator.push(
      MaterialPageRoute<void>(builder: (_) => const Text('Destination')),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 90));
    final fade = find.ancestor(
      of: find.text('Destination'),
      matching: find.byType(FadeTransition),
    );
    expect(
      tester.widget<FadeTransition>(fade.first).opacity.value,
      inExclusiveRange(0, 1),
    );
    navigator.pop();
    await tester.pumpAndSettle();
    expect(find.text('Destination'), findsNothing);
    expect(find.text('Source'), findsOneWidget);
  });
}
