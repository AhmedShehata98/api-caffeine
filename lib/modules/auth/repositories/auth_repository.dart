import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/core/error/result.dart';
import 'package:api_caffeine/modules/auth/models/auth_user.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';
import 'package:api_caffeine/modules/auth/models/email_code_purpose.dart';

abstract interface class AuthRepository {
  /// The user of the stored session, or `null` if there is none.
  AuthUser? get currentUser;

  /// Restores the stored user, refreshing an expired session before returning.
  /// Returns null when there is no recoverable session.
  Future<Result<AuthUser?>> restoreSession();

  /// Emits whenever the session user changes (sign in, sign out, link).
  Stream<AuthUser?> get userChanges;

  /// Failures from a GitHub redirect that no sign-in call is waiting for, e.g.
  /// the app was started fresh by the browser's link. Errors that happen before
  /// anyone listens are kept and delivered to the first listener.
  Stream<Failure> get callbackErrors;

  /// Creates an account and emails a code to confirm it. There is no session
  /// until [verifyEmailCode] succeeds.
  Future<Result<void>> signUp({
    required String fullName,
    required String email,
    required String password,
  });

  /// Adds an email and name to the stored guest session and emails a code.
  /// After [verifyEmailCode] the account still needs [updatePassword].
  Future<Result<void>> upgradeGuest({
    required String fullName,
    required String email,
  });

  /// Emails a code that lets the owner of [email] set a new password. Succeeds
  /// for unknown emails too, so it does not reveal who has an account.
  Future<Result<void>> sendPasswordReset(String email);

  /// Sends the code again.
  Future<Result<void>> resendEmailCode({
    required String email,
    required EmailCodePurpose purpose,
  });

  /// Checks an emailed code and starts the session it belongs to.
  Future<Result<AuthUser>> verifyEmailCode({
    required String email,
    required String code,
    required EmailCodePurpose purpose,
  });

  /// Fails with `EmailNotConfirmedFailure` if the email was never confirmed.
  Future<Result<AuthUser>> signInWithPassword({
    required String email,
    required String password,
  });

  /// Sets the password of the session user.
  Future<Result<AuthUser>> updatePassword(String password);

  /// Stores [image] and makes it the session user's profile picture.
  Future<Result<AuthUser>> uploadAvatar(AvatarImage image);

  /// Opens GitHub in the browser and links it to the current guest (same user
  /// id, so all data is kept). Completes when the browser returns to the app.
  /// Fails with `GitHubAccountExistsFailure` if the GitHub account is already
  /// registered.
  Future<Result<AuthUser>> linkGitHub();

  /// Opens GitHub in the browser and signs in to the account it belongs to,
  /// replacing the current session. Completes when the browser returns.
  Future<Result<AuthUser>> signInWithGitHub();

  /// Stops waiting for the browser; the pending call completes with a failure.
  void cancelPendingGitHub();

  Future<Result<void>> signOut();
}
