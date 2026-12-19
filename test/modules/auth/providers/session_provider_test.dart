import 'dart:async';
import 'dart:typed_data';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/auth/auth.dart';

import '../../../support/fake_backend.dart';

ProviderContainer _container(AuthRepository repository) =>
    ProviderContainer.test(
      overrides: [authRepositoryProvider.overrideWithValue(repository)],
    );

/// A container whose session is loaded, plus every user it exposed after.
Future<(SessionNotifier, List<AuthUser?>)> _session(
  AuthRepository repository,
) async {
  final container = _container(repository);
  await container.read(sessionProvider.future);
  final seen = <AuthUser?>[];
  container.listen(sessionProvider, (_, next) => seen.add(next.value));
  return (container.read(sessionProvider.notifier), seen);
}

final _picture = AvatarImage(bytes: Uint8List(4), extension: 'png');

void main() {
  group('start', () {
    test('restores the stored account', () async {
      final user = await _container(stubAuth(user: testUser))
          .read(sessionProvider.future);
      expect(user, testUser);
    });

    test('is signed out when nothing is stored', () async {
      final user = await _container(stubAuth(user: null))
          .read(sessionProvider.future);
      expect(user, isNull);
    });

    test('waits for restoration before exposing a user', () async {
      final repository = stubAuth(user: null);
      final restore = Completer<Result<AuthUser?>>();
      when(() => repository.restoreSession()).thenAnswer((_) => restore.future);
      final container = _container(repository);

      final user = container.read(sessionProvider.future);
      expect(container.read(sessionProvider).isLoading, isTrue);
      restore.complete(const Result.success(testUser));
      expect(await user, testUser);
    });

    test('an offline restore is an error, not a sign-out', () async {
      final repository = stubAuth();
      when(() => repository.restoreSession()).thenAnswer(
        (_) async => const Result.failure(NetworkFailure('offline')),
      );
      await expectLater(
        _container(repository).read(sessionProvider.future),
        throwsA(isA<NetworkFailure>()),
      );
    });
  });

  test('signs out when Supabase clears the active session', () async {
    final repository = stubAuth(user: testUser);
    final changes = StreamController<AuthUser?>.broadcast();
    addTearDown(changes.close);
    when(() => repository.userChanges).thenAnswer((_) => changes.stream);
    final (_, seen) = await _session(repository);

    when(() => repository.currentUser).thenReturn(null);
    changes.add(null);
    await pumpEventQueue();

    expect(seen, [null]);
  });

  test('sign out ends with no user; a failed one keeps the account', () async {
    final repository = FakeAuthRepository();
    final (session, seen) = await _session(repository);

    repository.nextFailure = const NetworkFailure('offline');
    expect((await session.signOut()).isSuccess, isFalse);
    expect(seen, isEmpty);

    expect((await session.signOut()).isSuccess, isTrue);
    await pumpEventQueue();
    expect(seen.last, isNull);
  });

  group('sign up', () {
    test('opens the account after the code, with its picture', () async {
      final repository = FakeAuthRepository.signedOut();
      final (session, seen) = await _session(repository);

      await session.signUp(
        fullName: 'Ada Lovelace',
        email: 'ada@test.dev',
        password: 'password1',
      );
      await pumpEventQueue();
      expect(seen, isEmpty);

      final result = await session.completeSignUp(
        email: 'ada@test.dev',
        code: FakeAuthRepository.validCode,
        password: 'password1',
        purpose: session.signUpCodePurpose,
        avatar: _picture,
      );
      await pumpEventQueue();

      expect(result.isSuccess, isTrue);
      expect(repository.calls, ['signUp', 'verify signUp', 'uploadAvatar']);
      expect(seen.last?.fullName, 'Ada Lovelace');
      expect(seen.last?.avatarUrl, isNotNull);
    });

    test('a wrong code stays signed out and can be corrected', () async {
      final repository = FakeAuthRepository.signedOut();
      final (session, seen) = await _session(repository);
      await session.signUp(
        fullName: 'Ada',
        email: 'ada@test.dev',
        password: 'password1',
      );
      Future<Result<Failure?>> complete(String code) => session.completeSignUp(
        email: 'ada@test.dev',
        code: code,
        password: 'password1',
        purpose: EmailCodePurpose.signUp,
      );

      expect((await complete('000000')).isSuccess, isFalse);
      expect(seen, isEmpty);
      expect((await complete(FakeAuthRepository.validCode)).isSuccess, isTrue);
      expect(seen.last?.id, 'acct-new');
    });

    test('a failed picture upload still opens the account', () async {
      final repository = FakeAuthRepository.signedOut()
        ..failures['uploadAvatar'] = const NetworkFailure('offline');
      final (session, seen) = await _session(repository);
      await session.signUp(
        fullName: 'Ada',
        email: 'ada@test.dev',
        password: 'password1',
      );

      final result = await session.completeSignUp(
        email: 'ada@test.dev',
        code: FakeAuthRepository.validCode,
        password: 'password1',
        purpose: EmailCodePurpose.signUp,
        avatar: _picture,
      );

      expect(result.isSuccess, isTrue);
      expect(result.valueOrNull, isA<NetworkFailure>());
      expect(seen.last?.id, 'acct-new');
    });

    test(
      'a stored guest keeps their id, and opens once it has a password',
      () async {
        final repository = FakeAuthRepository(user: guestUser)
          ..failures['updatePassword'] = const NetworkFailure('offline');
        final (session, seen) = await _session(repository);
        await session.signUp(
          fullName: 'Ada',
          email: 'ada@test.dev',
          password: 'password1',
        );
        Future<Result<Failure?>> complete() => session.completeSignUp(
          email: 'ada@test.dev',
          code: FakeAuthRepository.validCode,
          password: 'password1',
          purpose: EmailCodePurpose.guestUpgrade,
        );

        expect((await complete()).isSuccess, isFalse);
        await pumpEventQueue();
        expect(seen, isEmpty);

        expect((await complete()).isSuccess, isTrue);
        await pumpEventQueue();
        expect(seen.last?.id, guestUser.id);
        expect(seen.last?.isAnonymous, isFalse);
        expect(repository.calls, [
          'upgradeGuest',
          'verify guestUpgrade',
          'updatePassword',
          'updatePassword', // the accepted code is not sent twice
        ]);
      },
    );
  });

  group('password reset', () {
    test('opens the app only once the new password is saved', () async {
      final repository = FakeAuthRepository.signedOut()
        ..failures['updatePassword'] = const ValidationFailure('weak');
      final (session, seen) = await _session(repository);
      await session.sendPasswordReset('dev@test.dev');
      Future<Result<AuthUser>> reset() => session.resetPassword(
        email: 'dev@test.dev',
        code: FakeAuthRepository.validCode,
        password: 'password2',
      );

      expect((await reset()).failureOrNull?.message, 'weak');
      await pumpEventQueue();
      expect(seen, isEmpty);

      expect((await reset()).isSuccess, isTrue);
      expect(seen.last, testUser);
    });

    test('leaving halfway closes the session the code started', () async {
      final repository = FakeAuthRepository.signedOut()
        ..failures['updatePassword'] = const ValidationFailure('weak');
      final (session, seen) = await _session(repository);
      await session.sendPasswordReset('dev@test.dev');
      await session.resetPassword(
        email: 'dev@test.dev',
        code: FakeAuthRepository.validCode,
        password: 'password2',
      );

      await session.abandonCode();
      await pumpEventQueue();

      expect(repository.currentUser, isNull);
      expect(seen.whereType<AuthUser>(), isEmpty);
    });
  });

  test('AuthUser shows the full name, then the email', () {
    expect(testUser.label, 'Dev User');
    expect(testUser.copyWith(fullName: null).label, 'dev@test.dev');
    expect(guestUser.label, isNull);
  });
}
