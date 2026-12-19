import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/app/shell/app_shell.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/pipelines/pipelines.dart';

import '../../../support/fake_backend.dart';
import '../../../support/pump_app.dart';

class _Pipelines extends Mock implements PipelineRepository {}

final _github = find.widgetWithText(OutlinedButton, 'Continue with GitHub');
const _wrongCode = '000000';

/// A 1x1 PNG.
final _picture = AvatarImage(
  bytes: base64Decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGA'
    'WjR9awAAAABJRU5ErkJggg==',
  ),
  extension: 'png',
);

Finder _field(String label) => find.descendant(
  of: find.byWidgetPredicate(
    (w) => w is Semantics && w.properties.label == label,
  ),
  matching: find.byType(TextFormField),
);

Future<void> _type(WidgetTester tester, String label, String text) =>
    tester.enterText(_field(label), text);

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> _submit(WidgetTester tester, String label) =>
    _tap(tester, find.widgetWithText(FilledButton, label));

Future<void> _link(WidgetTester tester, String label) =>
    _tap(tester, find.widgetWithText(TextButton, label));

Future<void> _fillSignUp(WidgetTester tester) async {
  await _type(tester, 'Full name', 'Maya Lin');
  await _type(tester, 'Email', 'maya@test.dev');
  await _type(tester, 'Password', 'long-enough');
}

AuthUser? _user(ProviderContainer container) =>
    container.read(sessionProvider).value;

void main() {
  group('Log in', () {
    testWidgets('opens the app with the right password', (tester) async {
      final auth = FakeAuthRepository.signedOut();
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      expect(find.byType(AppShell), findsNothing);

      await _type(tester, 'Email', ' maya@test.dev ');
      await _type(tester, 'Password', 'secret');
      await _submit(tester, 'Log in');

      expect(auth.calls, ['password']);
      expect(_user(container)?.email, 'maya@test.dev');
      expect(find.byType(AuthScreen), findsNothing);
      expect(find.byType(AppShell), findsOneWidget);
    });

    testWidgets('checks the fields before calling the server', (tester) async {
      final auth = FakeAuthRepository.signedOut();
      await pumpApp(tester, FakeStore(), auth: auth);

      await _type(tester, 'Email', 'not-an-email');
      await _submit(tester, 'Log in');

      expect(find.text('Enter a valid email address.'), findsOneWidget);
      expect(find.text('Enter your password.'), findsOneWidget);
      expect(auth.calls, isEmpty);
    });

    testWidgets('explains a wrong password and keeps what was typed', (
      tester,
    ) async {
      final auth = FakeAuthRepository.signedOut()
        ..nextFailure = const AuthFailure('Wrong email or password.');
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await _type(tester, 'Email', 'maya@test.dev');
      await _type(tester, 'Password', 'wrong');
      await _submit(tester, 'Log in');

      expect(find.text('Wrong email or password.'), findsOneWidget);
      expect(find.text('maya@test.dev'), findsOneWidget);
      expect(_user(container), isNull);
    });

    testWidgets('an unconfirmed email gets a new code', (tester) async {
      final auth = FakeAuthRepository.signedOut()
        ..failures['password'] = const EmailNotConfirmedFailure();
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await _type(tester, 'Email', 'maya@test.dev');
      await _type(tester, 'Password', 'secret');
      await _submit(tester, 'Log in');

      expect(auth.calls, ['password', 'resend signUp']);
      expect(find.text('Confirm your email'), findsOneWidget);
      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _submit(tester, 'Confirm email');
      expect(_user(container), isNotNull);
    });

    testWidgets('the password can be shown', (tester) async {
      await pumpApp(tester, FakeStore(), auth: FakeAuthRepository.signedOut());
      bool hidden() => tester
          .widget<EditableText>(
            find.descendant(
              of: _field('Password'),
              matching: find.byType(EditableText),
            ),
          )
          .obscureText;
      expect(hidden(), isTrue);
      await _tap(tester, find.byTooltip('Show password'));
      expect(hidden(), isFalse);
    });
  });

  group('Sign up', () {
    Future<(ProviderContainer, FakeAuthRepository)> open(
      WidgetTester tester, {
      AvatarImage? picture,
    }) async {
      final auth = FakeAuthRepository.signedOut();
      final container = await pumpApp(
        tester,
        FakeStore(),
        auth: auth,
        extraOverrides: [
          pickAvatarProvider.overrideWithValue(() async => picture),
        ],
      );
      await _link(tester, 'Create an account');
      return (container, auth);
    }

    testWidgets('confirms the email before the app opens', (tester) async {
      final (container, auth) = await open(tester);
      await _fillSignUp(tester);
      await _submit(tester, 'Create account');

      expect(auth.calls, ['signUp']);
      expect(find.text('maya@test.dev'), findsOneWidget);
      expect(_user(container), isNull);

      await _type(tester, 'Code', _wrongCode);
      await _submit(tester, 'Confirm email');
      expect(find.text('That code is wrong or has expired.'), findsOneWidget);

      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _submit(tester, 'Confirm email');
      expect(_user(container)?.fullName, 'Maya Lin');
      expect(find.byType(AppShell), findsOneWidget);
    });

    testWidgets('requires a name, an email and a long password', (
      tester,
    ) async {
      final (_, auth) = await open(tester);
      await _type(tester, 'Password', 'short');
      await _submit(tester, 'Create account');

      expect(find.text('Enter your full name.'), findsOneWidget);
      expect(find.text('Enter a valid email address.'), findsOneWidget);
      expect(find.text('Use at least 8 characters.'), findsOneWidget);
      expect(auth.calls, isEmpty);
    });

    testWidgets('uploads the chosen picture after confirming', (tester) async {
      final (container, auth) = await open(tester, picture: _picture);
      await _link(tester, 'Add a picture');
      expect(find.text('Change picture'), findsOneWidget);
      await _fillSignUp(tester);
      await _submit(tester, 'Create account');
      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _submit(tester, 'Confirm email');

      expect(auth.calls, ['signUp', 'verify signUp', 'uploadAvatar']);
      expect(_user(container)?.avatarUrl, isNotNull);
    });

    testWidgets('a removed picture is not uploaded', (tester) async {
      final (_, auth) = await open(tester, picture: _picture);
      await _link(tester, 'Add a picture');
      await _link(tester, 'Remove');
      await _fillSignUp(tester);
      await _submit(tester, 'Create account');
      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _submit(tester, 'Confirm email');
      expect(auth.calls, ['signUp', 'verify signUp']);
    });

    testWidgets('a picture that cannot be saved does not block the account', (
      tester,
    ) async {
      final (container, auth) = await open(tester, picture: _picture);
      auth.failures['uploadAvatar'] = const StorageFailure('Offline');
      await _link(tester, 'Add a picture');
      await _fillSignUp(tester);
      await _submit(tester, 'Create account');
      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _submit(tester, 'Confirm email');

      expect(_user(container), isNotNull);
      expect(find.byType(AppShell), findsOneWidget);
      expect(
        find.text('Your account is ready, but the picture could not be saved.'),
        findsOneWidget,
      );
    });

    testWidgets('rejects a file that is too large', (tester) async {
      await open(
        tester,
        picture: AvatarImage(
          bytes: Uint8List(2 * 1024 * 1024 + 1),
          extension: 'png',
        ),
      );
      await _link(tester, 'Add a picture');
      expect(find.text('Choose a picture up to 2 MB.'), findsOneWidget);
      expect(find.text('Add a picture'), findsOneWidget);
    });

    testWidgets('can send the code again and go back', (tester) async {
      final (_, auth) = await open(tester);
      await _fillSignUp(tester);
      await _submit(tester, 'Create account');
      await _link(tester, 'Send a new one');
      expect(auth.calls.last, 'resend signUp');
      expect(find.text('We sent you a new code.'), findsOneWidget);

      await _link(tester, 'Back');
      expect(find.text('Create your account'), findsOneWidget);
      expect(find.text('maya@test.dev'), findsOneWidget);
    });
  });

  group('Email coming soon', () {
    void expectDisabled(WidgetTester tester, String submit) {
      expect(find.text('Email and password: coming soon'), findsOneWidget);
      for (final field in tester.widgetList<TextFormField>(
        find.byType(TextFormField),
      )) {
        expect(field.enabled, isFalse);
      }
      final button = find.widgetWithText(FilledButton, submit);
      expect(tester.widget<FilledButton>(button).onPressed, isNull);
    }

    test('is the default', () {
      final container = ProviderContainer();
      addTearDown(container.dispose);
      expect(container.read(emailSignInEnabledProvider), isFalse);
    });

    testWidgets('log in and sign up are disabled, GitHub works', (
      tester,
    ) async {
      final auth = FakeAuthRepository.signedOut();
      await pumpApp(tester, FakeStore(), auth: auth, emailSignIn: false);
      expectDisabled(tester, 'Log in');
      final forgot = find.widgetWithText(TextButton, 'Forgot password?');
      expect(tester.widget<TextButton>(forgot).onPressed, isNull);

      await _link(tester, 'Create an account');
      expectDisabled(tester, 'Create account');
      final picture = find.widgetWithText(TextButton, 'Add a picture');
      expect(tester.widget<TextButton>(picture).onPressed, isNull);

      await _tap(tester, _github);
      expect(auth.calls, ['signIn']);
      expect(find.byType(AppShell), findsOneWidget);
    });
  });

  group('Forgot password', () {
    testWidgets('the app stays closed until the new password is saved', (
      tester,
    ) async {
      final auth = FakeAuthRepository.signedOut()
        ..failures['updatePassword'] = const ValidationFailure(
          'Choose a stronger password.',
        );
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await _type(tester, 'Email', 'dev@test.dev');
      await _link(tester, 'Forgot password?');
      expect(find.text('dev@test.dev'), findsOneWidget); // kept
      await _submit(tester, 'Send code');

      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _type(tester, 'New password', 'password');
      await _submit(tester, 'Save and log in');
      expect(find.text('Choose a stronger password.'), findsOneWidget);
      expect(find.byType(AppShell), findsNothing);
      expect(_user(container), isNull);

      await _type(tester, 'New password', 'much-better-one');
      await _submit(tester, 'Save and log in');
      expect(find.byType(AppShell), findsOneWidget);
      // A code works once, so it was not sent again.
      expect(auth.calls.where((c) => c == 'verify passwordReset').length, 1);
    });

    testWidgets('leaving half way signs the reset session out', (tester) async {
      final auth = FakeAuthRepository.signedOut()
        ..failures['updatePassword'] = const NetworkFailure('Offline');
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await _link(tester, 'Forgot password?');
      await _type(tester, 'Email', 'dev@test.dev');
      await _submit(tester, 'Send code');
      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _type(tester, 'New password', 'much-better-one');
      await _submit(tester, 'Save and log in');
      await _link(tester, 'Back');

      expect(auth.calls.last, 'signOut');
      expect(find.text('Reset your password'), findsOneWidget);
      expect(_user(container), isNull);
    });
  });

  group('GitHub', () {
    testWidgets('waits for the browser, and Cancel returns', (tester) async {
      final auth = FakeAuthRepository.signedOut()..holdBrowser = true;
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await tester.tap(_github);
      await tester.pump();
      expect(find.text('Waiting for GitHub'), findsOneWidget);

      await tester.tap(find.widgetWithText(OutlinedButton, 'Cancel'));
      await tester.pumpAndSettle();
      expect(auth.calls, ['signIn', 'cancel']);
      expect(_github, findsOneWidget);
      expect(find.textContaining('cancelled'), findsNothing);
      expect(_user(container), isNull);
    });

    testWidgets('opens the app when the browser returns', (tester) async {
      final auth = FakeAuthRepository.signedOut()..holdBrowser = true;
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await tester.tap(_github);
      await tester.pump();
      auth.finishBrowser();
      await tester.pumpAndSettle();
      expect(_user(container)?.id, 'acct-github');
      expect(find.byType(AppShell), findsOneWidget);
    });

    testWidgets('a failure is explained and can be tried again', (
      tester,
    ) async {
      final auth = FakeAuthRepository.signedOut()
        ..nextFailure = const AuthFailure(
          'GitHub sign-in is not available right now.',
        );
      final container = await pumpApp(tester, FakeStore(), auth: auth);
      await _tap(tester, _github);
      expect(
        find.text('GitHub sign-in is not available right now.'),
        findsOneWidget,
      );
      await _tap(tester, _github);
      expect(_user(container)?.id, 'acct-github');
    });
  });

  group('Stored guest', () {
    const note = 'Signing up keeps your guest work.';
    final warning = find.text('Log in to an existing account?');

    testWidgets('starts on sign up and is upgraded in place', (tester) async {
      final auth = FakeAuthRepository(user: guestUser);
      final container = await pumpApp(tester, sampleStore(), auth: auth);
      expect(find.byType(AppShell), findsNothing);
      expect(find.text(note), findsOneWidget);

      await _fillSignUp(tester);
      await _submit(tester, 'Create account');
      await _type(tester, 'Code', FakeAuthRepository.validCode);
      await _submit(tester, 'Confirm email');

      expect(auth.calls, [
        'upgradeGuest',
        'verify guestUpgrade',
        'updatePassword',
      ]);
      expect(_user(container)?.id, guestUser.id);
      expect(warning, findsNothing);
      expect(find.byType(AppShell), findsOneWidget);
    });

    testWidgets('GitHub from sign up links the same user', (tester) async {
      final auth = FakeAuthRepository(user: guestUser);
      final container = await pumpApp(tester, sampleStore(), auth: auth);
      await _tap(tester, _github);
      expect(auth.calls, ['link']);
      expect(_user(container)?.id, guestUser.id);
    });

    testWidgets('a registered GitHub account warns before leaving the work', (
      tester,
    ) async {
      final auth = FakeAuthRepository(user: guestUser)
        ..githubAccountExists = true;
      final container = await pumpApp(tester, sampleStore(), auth: auth);
      await _tap(tester, _github);
      expect(warning, findsOneWidget);
      await _link(tester, 'Cancel');
      expect(auth.calls, ['link']);
      expect(_user(container)?.isAnonymous, isTrue);

      await _tap(tester, _github);
      await _submit(tester, 'Log in anyway');
      expect(auth.calls, ['link', 'link', 'signIn']);
      expect(_user(container)?.id, 'acct-github');
    });

    testWidgets('logging in warns only when there is work to lose', (
      tester,
    ) async {
      for (final (store, warns) in [
        (sampleStore(), true),
        (FakeStore(), false),
      ]) {
        final auth = FakeAuthRepository(user: guestUser);
        final pipelines = _Pipelines();
        when(() => pipelines.list(any()))
            .thenAnswer((_) async => const Result.success([]));
        final container = await pumpApp(
          tester,
          store,
          auth: auth,
          extraOverrides: [
            pipelineRepositoryProvider.overrideWithValue(pipelines),
          ],
        );
        await _link(tester, 'Log in');
        await _type(tester, 'Email', 'dev@test.dev');
        await _type(tester, 'Password', 'secret');
        await _submit(tester, 'Log in');

        expect(warning, warns ? findsOneWidget : findsNothing);
        if (warns) {
          expect(auth.calls, isEmpty);
          await _submit(tester, 'Log in anyway');
        }
        expect(_user(container)?.id, testUser.id);
        await tester.pumpWidget(const SizedBox()); // a fresh app next time
      }
    });

    testWidgets('warns when the guest data cannot be loaded', (tester) async {
      final auth = FakeAuthRepository(user: guestUser);
      final store = FakeStore()..failure = const NetworkFailure('Offline');
      await pumpApp(tester, store, auth: auth);
      await _link(tester, 'Log in');
      await _type(tester, 'Email', 'dev@test.dev');
      await _type(tester, 'Password', 'secret');
      await tester.tap(find.widgetWithText(FilledButton, 'Log in'));
      await tester.pump(const Duration(seconds: 11));
      await tester.pumpAndSettle();
      expect(warning, findsOneWidget);
      expect(auth.calls, isEmpty);
    });
  });
}
