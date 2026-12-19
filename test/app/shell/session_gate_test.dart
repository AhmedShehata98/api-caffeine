import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/app/router/app_router.dart';
import 'package:api_caffeine/app/shell/app_shell.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/requests/requests.dart';

import '../../support/fake_backend.dart';
import '../../support/pump_app.dart';

final _invite = Uri.parse('api-caffeine://invite/${'a' * 43}');

Future<void> _logIn(WidgetTester tester) async {
  await tester.enterText(find.byType(TextFormField).first, 'dev@test.dev');
  await tester.enterText(find.byType(TextFormField).last, 'secret');
  await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('shows sign-in without a session, the app with one', (
    tester,
  ) async {
    await pumpApp(tester, FakeStore(), auth: FakeAuthRepository.signedOut());
    expect(find.byType(AuthScreen), findsOneWidget);
    expect(find.byType(AppShell), findsNothing);

    await _logIn(tester);
    expect(find.byType(AuthScreen), findsNothing);
    expect(find.byType(AppShell), findsOneWidget);
  });

  testWidgets('a session that cannot be restored offers Retry', (tester) async {
    final auth = stubAuth();
    var online = false;
    when(auth.restoreSession).thenAnswer(
      (_) async => online
          ? const Result.success(testUser)
          : const Result.failure(NetworkFailure('Cannot reach the server.')),
    );
    await pumpApp(tester, FakeStore(), auth: auth);
    expect(find.text('Cannot reach the server.'), findsOneWidget);
    expect(find.byType(AuthScreen), findsNothing);

    online = true;
    await tester.tap(find.text('Retry'));
    await tester.pumpAndSettle();
    expect(find.byType(AppShell), findsOneWidget);
  });

  testWidgets('signing out closes dialogs and tabs and returns to the start', (
    tester,
  ) async {
    final auth = FakeAuthRepository();
    final container = await pumpApp(tester, sampleStore(), auth: auth);
    container.read(requestTabsProvider.notifier).openNew();
    container.read(appRouterProvider).go('/settings');
    await tester.pumpAndSettle();
    await tester.tap(find.byType(UserAvatar));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsOneWidget);

    // Signed out from elsewhere, for example an expired session.
    await auth.signOut();
    await tester.pumpAndSettle();

    expect(find.byType(AlertDialog), findsNothing);
    expect(find.byType(AuthScreen), findsOneWidget);
    expect(container.read(requestTabsProvider).tabs, isEmpty);
    expect(container.read(appRouterProvider).state.uri.path, '/collections');
  });

  testWidgets('an invitation waits for sign-in and then opens once', (
    tester,
  ) async {
    final links = StreamController<Uri>();
    // Not awaited: closing would wait for the test's fake clock.
    addTearDown(() => unawaited(links.close()));
    await pumpApp(
      tester,
      FakeStore(),
      auth: FakeAuthRepository.signedOut(),
      appLinks: links.stream,
    );
    links.add(_invite);
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);

    await _logIn(tester);
    expect(find.byType(AlertDialog), findsOneWidget);
    expect(find.text(_invite.toString()), findsOneWidget);
  });
}
