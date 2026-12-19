import 'dart:async';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/widgets.dart' show BuildContext;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:api_caffeine/core/database/supabase_client_provider.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/auth/models/auth_user.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';
import 'package:api_caffeine/modules/auth/models/email_code_purpose.dart';
import 'package:api_caffeine/modules/auth/repositories/auth_repository.dart';
import 'package:api_caffeine/modules/auth/repositories/auth_repository_impl.dart';
import 'package:api_caffeine/modules/auth/services/auth_validators.dart';

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepositoryImpl(ref.watch(supabaseClientProvider)),
);

/// Email and password need an SMTP server on the hosted Supabase project. Until
/// it has one, the sign-in screen shows them disabled as "coming soon".
final emailSignInEnabledProvider = Provider<bool>((ref) => false);

/// Whether the guest has work that signing in to another account would
/// discard (collections or environments). `auth` cannot see those modules, so
/// the app wires this in `app/di/`; the default is "no data".
final guestHasDataProvider = FutureProvider<bool>(
  (ref) => false,
  retry: (_, _) => null, // the sign-in screen asks the user instead
);

/// The app can protect session-local edits before an explicit account change.
final confirmAccountChangeProvider =
    Provider<Future<bool> Function(BuildContext)>(
      (ref) =>
          (_) async => true,
    );

/// Failures from a GitHub redirect nobody was waiting for.
final authCallbackErrorProvider = StreamProvider<Failure>(
  (ref) => ref.watch(authRepositoryProvider).callbackErrors,
);

/// Lets the user choose a profile picture, or returns null if they cancel. A
/// provider so tests can replace the native picker.
final pickAvatarProvider = Provider<Future<AvatarImage?> Function()>(
  (ref) => () async {
    final file = await FilePicker.pickFile(
      dialogTitle: 'Choose a picture',
      type: FileType.custom,
      allowedExtensions: avatarExtensions,
    );
    if (file == null) return null;
    return AvatarImage(
      bytes: await file.readAsBytes(),
      extension: file.name.split('.').last.toLowerCase(),
    );
  },
);

/// The current session user, or null when signed out. A guest session stored
/// by an older version is returned as is; the app shows the sign-in screen for
/// it. Errors carry a `Failure` as the error object.
final sessionProvider = AsyncNotifierProvider<SessionNotifier, AuthUser?>(
  SessionNotifier.new,
  retry: (_, _) => null, // the shell offers a manual Retry instead
);

class SessionNotifier extends AsyncNotifier<AuthUser?> {
  AuthRepository get _repository => ref.read(authRepositoryProvider);

  /// True while an emailed code has started a session that is not ready to use
  /// yet (the new password is still to be saved). Session changes are ignored
  /// meanwhile, so the app does not open halfway.
  bool _held = false;

  /// The emailed code was accepted. Codes work once, so a retry after a later
  /// step failed must not send it again.
  bool _codeAccepted = false;

  bool get _isGuest => state.value?.isAnonymous ?? false;

  @override
  Future<AuthUser?> build() async {
    final repository = ref.watch(authRepositoryProvider);

    final subscription = repository.userChanges.listen((user) {
      if (_held) return;
      if (user != null) {
        state = AsyncData(user);
      } else if (state.hasValue &&
          !state.isLoading &&
          repository.currentUser == null) {
        state = const AsyncData(null);
      }
    });
    ref.onDispose(subscription.cancel);

    final restored = await repository.restoreSession();
    return restored.when(
      // A GitHub redirect may have signed in while the session was restored.
      success: (user) => repository.currentUser ?? user,
      failure: (failure) => throw failure,
    );
  }

  /// Connects GitHub to the stored guest, keeping all of their data. Fails
  /// with `GitHubAccountExistsFailure` if that account is already registered.
  Future<Result<AuthUser>> linkGitHub() => _adopt(_repository.linkGitHub());

  /// Signs in to the account that owns the GitHub identity, creating it the
  /// first time.
  Future<Result<AuthUser>> signInWithGitHub() =>
      _adopt(_repository.signInWithGitHub());

  /// Stops waiting for the browser (the Cancel button).
  void cancelGitHub() => _repository.cancelPendingGitHub();

  Future<Result<AuthUser>> signInWithPassword({
    required String email,
    required String password,
  }) =>
      _adopt(_repository.signInWithPassword(email: email, password: password));

  /// Emails a code; [completeSignUp] finishes the account with it. A stored
  /// guest is upgraded in place, so their data is kept.
  Future<Result<void>> signUp({
    required String fullName,
    required String email,
    required String password,
  }) => _isGuest
      ? _repository.upgradeGuest(fullName: fullName, email: email)
      : _repository.signUp(
          fullName: fullName,
          email: email,
          password: password,
        );

  /// What the code sent by [signUp] confirms.
  EmailCodePurpose get signUpCodePurpose =>
      _isGuest ? EmailCodePurpose.guestUpgrade : EmailCodePurpose.signUp;

  /// Confirms the email of a new account and opens it. A picture that cannot
  /// be stored does not undo the account: that failure is the success value.
  Future<Result<Failure?>> completeSignUp({
    required String email,
    required String code,
    required String password,
    required EmailCodePurpose purpose,
    AvatarImage? avatar,
  }) async {
    var ready = await _acceptCode(email, code, purpose);
    if (ready.isSuccess && purpose == EmailCodePurpose.guestUpgrade) {
      ready = await _repository.updatePassword(password);
    }
    final user = ready.valueOrNull;
    if (user == null) return Result.failure(ready.failureOrNull!);

    final uploaded = avatar == null
        ? null
        : await _repository.uploadAvatar(avatar);
    _open(uploaded?.valueOrNull ?? user);
    return Result.success(uploaded?.failureOrNull);
  }

  Future<Result<void>> sendPasswordReset(String email) =>
      _repository.sendPasswordReset(email);

  Future<Result<void>> resendEmailCode({
    required String email,
    required EmailCodePurpose purpose,
  }) => _repository.resendEmailCode(email: email, purpose: purpose);

  /// Saves the new password, then opens the account.
  Future<Result<AuthUser>> resetPassword({
    required String email,
    required String code,
    required String password,
  }) async {
    final accepted = await _acceptCode(
      email,
      code,
      EmailCodePurpose.passwordReset,
    );
    if (!accepted.isSuccess) return accepted;
    final updated = await _repository.updatePassword(password);
    if (updated case Success(:final value)) _open(value);
    return updated;
  }

  /// Leaves a code step. If its code was already accepted, that half-finished
  /// session is closed.
  Future<void> abandonCode() async {
    if (!_codeAccepted) return;
    await _repository.signOut();
    _held = false;
    _codeAccepted = false;
    state = AsyncData(_repository.currentUser);
  }

  /// Signs out; the app shows the sign-in screen.
  Future<Result<void>> signOut() async {
    final result = await _repository.signOut();
    if (_repository.currentUser == null) state = const AsyncData(null);
    return result;
  }

  Future<Result<AuthUser>> _acceptCode(
    String email,
    String code,
    EmailCodePurpose purpose,
  ) async {
    final current = _repository.currentUser;
    if (_codeAccepted && current != null) return Result.success(current);
    _held = true;
    final result = await _repository.verifyEmailCode(
      email: email,
      code: code,
      purpose: purpose,
    );
    _codeAccepted = result.isSuccess;
    if (!result.isSuccess) _held = false;
    return result;
  }

  void _open(AuthUser user) {
    _held = false;
    _codeAccepted = false;
    state = AsyncData(user);
  }

  Future<Result<AuthUser>> _adopt(Future<Result<AuthUser>> pending) async {
    final result = await pending;
    if (result case Success(:final value)) state = AsyncData(value);
    return result;
  }
}
