import 'dart:async';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:supabase_flutter/supabase_flutter.dart' as supabase;
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/auth/models/auth_user.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';
import 'package:api_caffeine/modules/auth/models/email_code_purpose.dart';
import 'package:api_caffeine/modules/auth/models/email_not_confirmed_failure.dart';
import 'package:api_caffeine/modules/auth/models/github_account_exists_failure.dart';
import 'package:api_caffeine/modules/auth/repositories/auth_repository.dart';

/// Where GitHub sends the browser back to. Registered as a URL scheme in the
/// desktop runners and listed in Supabase's allowed redirect URLs.
const authRedirectUrl = 'api-caffeine://auth-callback';

/// How long to wait for the user to finish in the browser.
const _browserTimeout = Duration(minutes: 5);

/// How long a plain Supabase auth call may take before it counts as a network
/// failure. Without it a blocked connection leaves the app loading forever.
const _requestTimeout = Duration(seconds: 20);

/// A picture upload can be slower than a plain auth call.
const _uploadTimeout = Duration(seconds: 60);

const _avatarBucket = 'avatars';

const _emailTaken = AuthFailure(
  'That email already has an account. Log in instead.',
);

class AuthRepositoryImpl implements AuthRepository {
  AuthRepositoryImpl(this._client) {
    // Listen from the start: a redirect that opened the app fresh can fail
    // before any widget exists. A single-subscription controller buffers it.
    // ignore: cancel_subscriptions, lives as long as the repository (app).
    _client.auth.onAuthStateChange.listen(
      (_) {},
      onError: (Object error) {
        if (_pending == null) _callbackErrors.add(_mapError(error));
      },
    );
  }

  final supabase.SupabaseClient _client;

  final _callbackErrors = StreamController<Failure>();
  Completer<Result<AuthUser>>? _pending;
  StreamSubscription<supabase.AuthState>? _pendingSubscription;
  Timer? _pendingTimeout;

  @override
  AuthUser? get currentUser => _toAuthUser(_client.auth.currentUser);

  @override
  Future<Result<AuthUser?>> restoreSession() async {
    if (_client.auth.currentSession?.isExpired == true) {
      try {
        await _client.auth.refreshSession().timeout(_requestTimeout);
      } on Object catch (error) {
        final session = _client.auth.currentSession;
        // GoTrue clears rejected sessions before reporting the refresh error.
        // A transient failure leaves the expired session available for retry.
        if (session == null && error is supabase.AuthException) {
          return const Result.success(null);
        }
        if (session?.isExpired != false) {
          return Result.failure(_mapError(error));
        }
      }
    }
    return Result.success(currentUser);
  }

  @override
  Stream<AuthUser?> get userChanges => _client.auth.onAuthStateChange
      // Errors from the OAuth redirect arrive on this stream too. The pending
      // GitHub call in `_viaBrowser` reports them; here they are not user
      // changes, so drop them instead of leaving them unhandled.
      .handleError((Object _) {})
      .where(
        (state) =>
            state.event == supabase.AuthChangeEvent.signedOut ||
            state.session?.isExpired == false,
      )
      .map((state) => _toAuthUser(state.session?.user))
      .distinct();

  @override
  Stream<Failure> get callbackErrors => _callbackErrors.stream;

  @override
  Future<Result<void>> signUp({
    required String fullName,
    required String email,
    required String password,
  }) async {
    try {
      final response = await _client.auth
          .signUp(
            email: email,
            password: password,
            data: {'full_name': fullName},
          )
          .timeout(_requestTimeout);
      // For a registered email Supabase reports success, sends no code and
      // returns a user without identities. Waiting for a code would be a dead
      // end, so say what happened.
      if (response.user?.identities?.isEmpty ?? false) {
        return const Result.failure(_emailTaken);
      }
      return const Result.success(null);
    } on Object catch (error) {
      return Result.failure(mapEmailAuthError(error));
    }
  }

  @override
  Future<Result<void>> upgradeGuest({
    required String fullName,
    required String email,
  }) => _send(
    () => _client.auth.updateUser(
      supabase.UserAttributes(email: email, data: {'full_name': fullName}),
    ),
  );

  @override
  Future<Result<void>> sendPasswordReset(String email) =>
      _send(() => _client.auth.resetPasswordForEmail(email));

  @override
  Future<Result<void>> resendEmailCode({
    required String email,
    required EmailCodePurpose purpose,
  }) => switch (purpose) {
    EmailCodePurpose.passwordReset => sendPasswordReset(email),
    EmailCodePurpose.signUp || EmailCodePurpose.guestUpgrade => _send(
      () => _client.auth.resend(email: email, type: _otpType(purpose)),
    ),
  };

  @override
  Future<Result<AuthUser>> verifyEmailCode({
    required String email,
    required String code,
    required EmailCodePurpose purpose,
  }) => _fetchUser(
    () async => (await _client.auth.verifyOTP(
      email: email,
      token: code,
      type: _otpType(purpose),
    )).user,
  );

  @override
  Future<Result<AuthUser>> signInWithPassword({
    required String email,
    required String password,
  }) => _fetchUser(
    () async => (await _client.auth.signInWithPassword(
      email: email,
      password: password,
    )).user,
  );

  @override
  Future<Result<AuthUser>> updatePassword(String password) => _fetchUser(
    () async => (await _client.auth.updateUser(
      supabase.UserAttributes(password: password),
    )).user,
  );

  @override
  Future<Result<AuthUser>> uploadAvatar(AvatarImage image) async {
    final userId = _client.auth.currentUser?.id;
    if (userId == null) {
      return const Result.failure(AuthFailure('No active session.'));
    }
    final bucket = _client.storage.from(_avatarBucket);
    // A new name per upload, so a replaced picture is never served from cache.
    final path =
        '$userId/${DateTime.now().millisecondsSinceEpoch}.${image.extension}';
    try {
      await bucket
          .uploadBinary(
            path,
            image.bytes,
            fileOptions: supabase.FileOptions(contentType: image.mimeType),
          )
          .timeout(_uploadTimeout);
    } on Object catch (error) {
      return Result.failure(mapEmailAuthError(error));
    }
    return _fetchUser(
      () async => (await _client.auth.updateUser(
        supabase.UserAttributes(
          data: {'avatar_url': bucket.getPublicUrl(path)},
        ),
      )).user,
    );
  }

  @override
  Future<Result<AuthUser>> linkGitHub() => _viaBrowser(
    () => _client.auth.linkIdentity(
      supabase.OAuthProvider.github,
      redirectTo: authRedirectUrl,
    ),
  );

  @override
  Future<Result<AuthUser>> signInWithGitHub() => _viaBrowser(
    () => _client.auth.signInWithOAuth(
      supabase.OAuthProvider.github,
      redirectTo: authRedirectUrl,
    ),
  );

  @override
  void cancelPendingGitHub() => _finish(
    const Result.failure(AuthFailure('GitHub sign-in was cancelled.')),
  );

  @override
  Future<Result<void>> signOut() async {
    try {
      await _client.auth.signOut().timeout(_requestTimeout);
      return const Result.success(null);
    } on Object catch (error) {
      return Result.failure(_mapError(error));
    }
  }

  supabase.OtpType _otpType(EmailCodePurpose purpose) => switch (purpose) {
    EmailCodePurpose.signUp => supabase.OtpType.signup,
    EmailCodePurpose.guestUpgrade => supabase.OtpType.emailChange,
    EmailCodePurpose.passwordReset => supabase.OtpType.recovery,
  };

  /// Runs an email call whose answer carries nothing the app needs.
  Future<Result<void>> _send(Future<Object?> Function() call) async {
    try {
      await call().timeout(_requestTimeout);
      return const Result.success(null);
    } on Object catch (error) {
      return Result.failure(mapEmailAuthError(error));
    }
  }

  /// Runs an email or password call that answers with the session user.
  Future<Result<AuthUser>> _fetchUser(
    Future<supabase.User?> Function() call,
  ) async {
    try {
      final user = _toAuthUser(await call().timeout(_requestTimeout));
      return user == null
          ? const Result.failure(UnexpectedFailure())
          : Result.success(user);
    } on Object catch (error) {
      return Result.failure(mapEmailAuthError(error));
    }
  }

  /// Opens the browser, then waits for Supabase to report a signed-in account
  /// (or an error from the redirect).
  Future<Result<AuthUser>> _viaBrowser(Future<bool> Function() launch) async {
    cancelPendingGitHub();
    final completer = Completer<Result<AuthUser>>();
    _pending = completer;
    _pendingSubscription = _client.auth.onAuthStateChange.listen((state) {
      final user = _toAuthUser(state.session?.user);
      if (user != null && !user.isAnonymous) _finish(Result.success(user));
    }, onError: (Object error) => _finish(Result.failure(_mapError(error))));
    _pendingTimeout = Timer(
      _browserTimeout,
      () => _finish(
        const Result.failure(
          AuthFailure('GitHub sign-in timed out. Try again.'),
        ),
      ),
    );

    try {
      if (!await launch()) {
        _finish(
          const Result.failure(AuthFailure('Could not open your browser.')),
        );
      }
    } on Object catch (error) {
      _finish(Result.failure(_mapError(error)));
    }
    return completer.future;
  }

  void _finish(Result<AuthUser> result) {
    final completer = _pending;
    _pending = null;
    unawaited(_pendingSubscription?.cancel());
    _pendingSubscription = null;
    _pendingTimeout?.cancel();
    _pendingTimeout = null;
    if (completer != null && !completer.isCompleted) completer.complete(result);
  }

  Failure _mapError(Object error) => mapAuthError(error);

  AuthUser? _toAuthUser(supabase.User? user) {
    if (user == null) return null;
    final metadata = user.userMetadata ?? const <String, dynamic>{};
    // Same order as the database trigger that fills `users.full_name`.
    String? first(List<String> keys) {
      for (final key in keys) {
        final value = metadata[key];
        if (value is String && value.isNotEmpty) return value;
      }
      return null;
    }

    return AuthUser(
      id: user.id,
      isAnonymous: user.isAnonymous,
      email: user.email,
      fullName: first(['full_name', 'name', 'user_name']),
      avatarUrl: first(['avatar_url']),
    );
  }
}

/// Like [mapAuthError], for the email and password calls. An email that is
/// already registered is not a GitHub conflict here.
@visibleForTesting
Failure mapEmailAuthError(Object error) {
  if (error is supabase.AuthException) {
    switch (error.code) {
      case 'invalid_credentials':
        return const AuthFailure('Wrong email or password.');
      case 'email_not_confirmed':
        return const EmailNotConfirmedFailure();
      case 'otp_expired':
        return const AuthFailure('That code is wrong or has expired.');
      case 'weak_password':
        return const ValidationFailure('Choose a stronger password.');
      case 'same_password':
        return const ValidationFailure(
          'Choose a password that is different from the old one.',
        );
      case 'email_exists' || 'user_already_exists':
        return _emailTaken;
      case 'email_address_invalid' || 'validation_failed':
        return const ValidationFailure('Enter a valid email address.');
      case 'over_email_send_rate_limit' || 'over_request_rate_limit':
        return const AuthFailure('Too many attempts. Try again in a minute.');
      case 'signup_disabled' || 'email_provider_disabled':
        return const AuthFailure('Email sign-up is not available right now.');
    }
  }
  return mapSupabaseError(error);
}

/// Turns a Supabase error into a `Failure` with a clear message. Public only
/// so tests can feed it the exact exceptions `supabase_flutter` produces.
///
/// For a redirect error the `AuthException` carries the description as
/// `message`, the `error_code` as `statusCode` and the `error` as `code`.
@visibleForTesting
Failure mapAuthError(Object error) {
  if (error is supabase.AuthException) {
    final text = '${error.code} ${error.statusCode} ${error.message}'
        .toLowerCase();
    // The GitHub account (or its email) already belongs to an API Caffeine user.
    if (text.contains('identity_already_exists') ||
        text.contains('already linked') ||
        text.contains('email_exists') ||
        text.contains('user_already_exists') ||
        text.contains('already been registered') ||
        text.contains('already registered') ||
        text.contains('already exists')) {
      return const GitHubAccountExistsFailure();
    }
    if (text.contains('access_denied')) {
      return const AuthFailure('GitHub sign-in was cancelled.');
    }
    if (text.contains('provider_disabled') ||
        text.contains('manual_linking_disabled') ||
        text.contains('not enabled')) {
      return const AuthFailure('GitHub sign-in is not available right now.');
    }
    if (text.contains('rate_limit')) {
      return const AuthFailure('Too many attempts. Try again in a minute.');
    }
  }
  return mapSupabaseError(error);
}
