import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:api_caffeine/core/ui/widgets/confirm_dialog.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

import '../support/fake_backend.dart';
import '../support/load_bundled_test_fonts.dart';
import '../support/pump_app.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadBundledTestFonts);
  testWidgets(
    'keyboard filter and cancel restore focus with labeled controls',
    (tester) async {
      await pumpApp(tester, FakeStore());
      await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyK);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
      await tester.pumpAndSettle();
      final filter = tester.widget<TextField>(find.byType(TextField).first);
      expect(filter.focusNode!.hasFocus, isTrue);
      final result = showConfirmDialog(
        tester.element(find.byType(TextField).first),
        title: 'Discard edits?',
        message: 'Unsaved changes will be lost.',
        confirmLabel: 'Discard',
        destructive: true,
      );
      await tester.pumpAndSettle();
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(await result, isFalse);
      expect(filter.focusNode!.hasFocus, isTrue);
    },
  );
  for (final theme in [AppTheme.dark, AppTheme.light]) {
    for (final stacked in [true, false]) {
      testWidgets('desktop resize ${theme.brightness}, stacked=$stacked', (
        tester,
      ) async {
        final dispatcher = tester.platformDispatcher;
        addTearDown(dispatcher.clearTextScaleFactorTestValue);
        final container = await pumpApp(tester, FakeStore(), theme: theme);
        if (!stacked) {
          await tester.tap(find.byTooltip('Show panes side by side').first);
          await tester.pumpAndSettle();
        }
        tester.view.physicalSize = const Size(1024, 640);
        dispatcher.textScaleFactorTestValue = 2;
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.tap(find.byTooltip('New request'));
        await tester.pumpAndSettle();
        const url = 'https://example.test/users/1234567890?include=details';
        container.read(requestDraftProvider.notifier)
          ..setMethod(HttpMethod.options)
          ..setUrl(url);
        await tester.pumpAndSettle();
        final field = find.byWidgetPredicate(
          (w) =>
              w is TextField && w.decoration?.hintText == 'Enter request URL',
        );
        await tester.tap(field);
        await tester.pumpAndSettle();
        for (final size in const [
          Size(1024, 640),
          Size(1280, 800),
          Size(1366, 768),
          Size(1440, 900),
          Size(1920, 1080),
        ]) {
          for (final scale in [1.0, 1.25, 1.5, 2.0]) {
            tester.view.physicalSize = size;
            dispatcher.textScaleFactorTestValue = scale;
            await tester.pumpAndSettle();
            expect(tester.takeException(), isNull, reason: '$size at $scale');
            expect(
              find.byTooltip('Send (Ctrl+Enter)').hitTestable(),
              findsOneWidget,
            );
            expect(
              find.byTooltip('Save (Ctrl+S)').hitTestable(),
              findsOneWidget,
            );
            expect(container.read(requestDraftProvider).url, url);
            expect(tester.widget<TextField>(field).focusNode!.hasFocus, isTrue);
          }
        }
        tester.view.physicalSize = const Size(1024, 640);
        await tester.pumpAndSettle();
        for (final delta in [-900.0, 900.0]) {
          await tester.drag(
            find.bySemanticsLabel('Resize panels'),
            stacked ? Offset(0, delta) : Offset(delta, 0),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          expect(
            find.byTooltip('Send (Ctrl+Enter)').hitTestable(),
            findsOneWidget,
          );
          expect(container.read(requestDraftProvider).url, url);
        }
      });
    }
  }
}
