import 'package:api_caffeine/modules/pipelines/services/pipeline_sample_fields.dart';
import 'package:api_caffeine/modules/pipelines/services/pipeline_schema_fields.dart';
import 'package:api_caffeine/modules/pipelines/widgets/pipeline_field_browser.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  for (final brightness in Brightness.values) {
    testWidgets(
      'merges indexed fields and preserves escaped keys in $brightness',
      (tester) async {
        const path = r'[0]["order.id"]["a\"b"]';
        String? result;
        await tester.pumpWidget(
          MaterialApp(
            theme: ThemeData(brightness: brightness),
            home: Scaffold(
              body: Builder(
                builder: (context) => TextButton(
                  onPressed: () async {
                    result = await showDialog<String>(
                      context: context,
                      builder: (_) => const PipelineFieldBrowser(
                        samples: [PipelineSampleField(path, 'masked')],
                        schema: [
                          PipelineSchemaField(path, 'string'),
                          PipelineSchemaField('[0]["name"]', 'string'),
                        ],
                        selectedPath: path,
                      ),
                    );
                  },
                  child: const Text('Browse'),
                ),
              ),
            ),
          ),
        );
        await tester.tap(find.text('Browse'));
        await tester.pumpAndSettle();
        expect(find.text('a"b'), findsOneWidget);
        expect(find.text('Sample · masked   Schema · string'), findsOneWidget);
        expect(
          tester.widget<ListTile>(find.byKey(const ValueKey(path))).selected,
          isTrue,
        );
        expect(
          tester.getSemantics(find.byTooltip('Collapse [0]')),
          isSemantics(isExpanded: true),
        );
        await tester.tap(find.text('[0]'));
        await tester.pumpAndSettle();
        expect(find.text('order.id'), findsNothing);
        expect(
          tester.getSemantics(find.byTooltip('Expand [0]')),
          isSemantics(isExpanded: false),
        );
        await tester.tap(find.byTooltip('Expand [0]'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('a"b'));
        await tester.pumpAndSettle();
        expect(result, path);
        result = null;
        await tester.tap(find.text('Browse'));
        await tester.pumpAndSettle();
        final search = find.widgetWithText(TextField, 'Search response paths');
        await tester.enterText(search, '[0]');
        await tester.pumpAndSettle();
        await tester.testTextInput.receiveAction(TextInputAction.search);
        await tester.pumpAndSettle();
        expect(find.text('2 matching fields'), findsOneWidget);
        await tester.enterText(search, 'missing');
        await tester.pumpAndSettle();
        await tester.testTextInput.receiveAction(TextInputAction.search);
        await tester.pumpAndSettle();
        expect(find.text('No matching fields.'), findsOneWidget);
        await tester.enterText(search, 'order.id');
        await tester.pumpAndSettle();
        expect(
          tester.getSemantics(find.text('1 match · Press Enter to select')),
          isSemantics(isLiveRegion: true),
        );
        await tester.testTextInput.receiveAction(TextInputAction.search);
        await tester.pumpAndSettle();
        expect(result, path);
      },
    );
  }
}
