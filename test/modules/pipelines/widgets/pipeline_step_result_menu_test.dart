import 'package:api_caffeine/modules/pipelines/models/pipeline_definition.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_step_result_menu.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('keyboard selects a distant result and Escape preserves it', (
    tester,
  ) async {
    final steps = [
      for (var i = 1; i <= 100; i++)
        PipelineStep(id: 's$i', name: 'Step $i', requestId: 'r'),
    ];
    var selected = steps[89];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) => PipelineStepResultMenu(
              steps: steps,
              selected: selected,
              onSelected: (id) => setState(() {
                selected = steps.firstWhere((step) => step.id == id);
              }),
            ),
          ),
        ),
      ),
    );
    Future<void> press(LogicalKeyboardKey key) async {
      await tester.sendKeyEvent(key);
      await tester.pumpAndSettle();
    }

    await press(LogicalKeyboardKey.tab);
    await press(LogicalKeyboardKey.enter);
    expect(
      find.widgetWithText(MenuItemButton, 'Step 90').hitTestable(),
      findsOneWidget,
    );
    expect(find.byType(MenuItemButton).evaluate().length, lessThan(30));
    for (var i = 0; i < 10; i++) {
      await press(LogicalKeyboardKey.arrowDown);
    }
    await press(LogicalKeyboardKey.enter);
    expect(selected.id, 's100');
    expect(find.byType(MenuItemButton), findsNothing);
    await press(LogicalKeyboardKey.enter);
    expect(
      find.widgetWithText(MenuItemButton, 'Step 100').hitTestable(),
      findsOneWidget,
    );
    await press(LogicalKeyboardKey.arrowUp);
    await press(LogicalKeyboardKey.escape);
    expect(find.byType(MenuItemButton), findsNothing);
    expect(selected.id, 's100');
  });
}
