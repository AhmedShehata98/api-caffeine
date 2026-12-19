import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/ui/widgets/person_avatar.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

import '../../support/fake_backend.dart';
import '../../support/pump_app.dart';

final _dialog = find.byType(AlertDialog);
final _signOut = find.widgetWithText(FilledButton, 'Sign out');

Future<void> _openAccount(WidgetTester tester) async {
  await tester.tap(find.byType(UserAvatar));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('shows the picture, full name and email', (tester) async {
    const url = 'https://avatars.test/maya.png';
    await pumpApp(
      tester,
      FakeStore(),
      auth: FakeAuthRepository(user: testUser.copyWith(avatarUrl: url)),
    );
    await _openAccount(tester);

    expect(find.text('Dev User'), findsOneWidget);
    expect(find.text('dev@test.dev'), findsOneWidget);
    // The nav rail and the dialog; the initial stays below a missing picture.
    final avatars = tester.widgetList<PersonAvatar>(find.byType(PersonAvatar));
    expect(avatars.map((a) => a.imageUrl), [url, url]);
    expect(find.text('D'), findsNWidgets(2));
  });

  testWidgets('shows the email once when there is no name', (tester) async {
    const user = AuthUser(id: 'u', isAnonymous: false, email: 'a@b.co');
    await pumpApp(tester, FakeStore(), auth: FakeAuthRepository(user: user));
    await _openAccount(tester);
    expect(find.text('a@b.co'), findsOneWidget);
  });

  testWidgets('signing out returns to the sign-in page without the tabs', (
    tester,
  ) async {
    final auth = FakeAuthRepository();
    final container = await pumpApp(tester, FakeStore(), auth: auth);
    container.read(requestTabsProvider.notifier).openNew();
    await _openAccount(tester);
    await tester.tap(_signOut);
    await tester.pumpAndSettle();

    expect(auth.calls, ['signOut']);
    expect(_dialog, findsNothing);
    expect(find.byType(AuthScreen), findsOneWidget);
    expect(container.read(sessionProvider).value, isNull);
    expect(container.read(requestTabsProvider).tabs, isEmpty);
  });

  testWidgets('a failed sign-out is reported and the user stays signed in', (
    tester,
  ) async {
    final auth = FakeAuthRepository()
      ..nextFailure = const NetworkFailure('Cannot reach the server.');
    final container = await pumpApp(tester, FakeStore(), auth: auth);
    await _openAccount(tester);
    await tester.tap(_signOut);
    await tester.pumpAndSettle();

    expect(find.text('Cannot reach the server.'), findsOneWidget);
    expect(container.read(sessionProvider).value, testUser);
  });
}
