import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/ui/theme/app_theme.dart';
import 'package:api_caffeine/core/ui/widgets/notice_banner.dart';
import 'package:api_caffeine/core/ui/widgets/person_avatar.dart';
import 'package:api_caffeine/core/ui/widgets/role_pill.dart';
import 'package:api_caffeine/modules/audit/widgets/audit_log_panel.dart';

Widget _host(Widget child) => MaterialApp(
  theme: AppTheme.dark,
  home: Scaffold(
    body: Center(child: SizedBox(width: 600, child: child)),
  ),
);

void main() {
  testWidgets('banner shows the message, action and dismiss', (tester) async {
    var acted = false;
    var dismissed = false;
    await tester.pumpWidget(
      _host(
        NoticeBanner(
          message: 'Request requires a secret that is not set on this device',
          actionLabel: 'Open Environments',
          onAction: () => acted = true,
          onDismiss: () => dismissed = true,
        ),
      ),
    );

    expect(find.textContaining('requires a secret'), findsOneWidget);
    await tester.tap(find.text('Open Environments'));
    await tester.tap(find.text('Dismiss'));
    expect(acted, isTrue);
    expect(dismissed, isTrue);
  });

  testWidgets('a long banner message stays on one line', (tester) async {
    await tester.pumpWidget(_host(NoticeBanner(message: 'x ' * 200)));

    final text = tester.widget<Text>(find.byType(Text));
    expect(text.maxLines, 1);
    expect(tester.takeException(), isNull);
  });

  testWidgets('avatar shows the initial and role pill its label', (
    tester,
  ) async {
    await tester.pumpWidget(
      _host(
        const Row(
          children: [
            PersonAvatar(name: 'mona ali'),
            RolePill('Owner', highlight: true),
          ],
        ),
      ),
    );

    expect(find.text('M'), findsOneWidget);
    expect(find.text('Owner'), findsOneWidget);
  });

  test('relativeTime phrases recent and old entries', () {
    final now = DateTime(2026, 12, 18, 12);
    expect(relativeTime(now, now: now), 'just now');
    expect(
      relativeTime(now.subtract(const Duration(minutes: 5)), now: now),
      '5 min ago',
    );
    expect(
      relativeTime(now.subtract(const Duration(hours: 3)), now: now),
      '3 h ago',
    );
    expect(
      relativeTime(now.subtract(const Duration(hours: 30)), now: now),
      'yesterday',
    );
    expect(
      relativeTime(now.subtract(const Duration(days: 4)), now: now),
      '4 days ago',
    );
    expect(relativeTime(DateTime(2026, 1, 2), now: now), '2026-01-02');
  });
}
