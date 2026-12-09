import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_assertion_dialog.dart';

void main() {
  testWidgets('validates status range and preserves draft after save failure', (
    tester,
  ) async {
    var attempts = 0;
    Map<String, dynamic>? saved;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: PipelineAssertionDialog(
            save: (assertion) async {
              attempts++;
              saved = assertion;
              return attempts == 1
                  ? const Result.failure(StorageFailure('Save failed.'))
                  : const Result.success(null);
            },
          ),
        ),
      ),
    );
    await tester.tap(find.text('Equals').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('In range').last);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Minimum status'),
      '500',
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Maximum status'),
      '400',
    );
    await tester.tap(find.text('Save assertion'));
    await tester.pumpAndSettle();
    expect(find.textContaining('valid HTTP status'), findsOneWidget);
    expect(attempts, 0);
    await tester.enterText(
      find.widgetWithText(TextField, 'Maximum status'),
      '599',
    );
    await tester.tap(find.text('Save assertion'));
    await tester.pumpAndSettle();
    expect(find.text('Save failed.'), findsOneWidget);
    expect(find.text('500'), findsOneWidget);
    await tester.tap(find.text('Save assertion'));
    await tester.pumpAndSettle();
    expect(saved!['expected'], {'min': 500, 'max': 599});
    expect(attempts, 2);
  });

  testWidgets('edits a JSON assertion and saves a typed value', (tester) async {
    Map<String, dynamic>? saved;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: PipelineAssertionDialog(
            existing: const {
              'id': 'existing',
              'source': 'body',
              'operator': 'equals',
              'path': r'$.count',
              'expected': 1,
            },
            save: (assertion) async {
              saved = assertion;
              return const Result.success(null);
            },
          ),
        ),
      ),
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Expected JSON value'),
      '42',
    );
    await tester.tap(find.text('Save assertion'));
    await tester.pumpAndSettle();
    expect(saved!['id'], 'existing');
    expect(saved!['expected'], 42);
  });
}
