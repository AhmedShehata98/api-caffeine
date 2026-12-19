import 'package:freezed_annotation/freezed_annotation.dart';

part 'auth_user.freezed.dart';

/// The user of the current session. [isAnonymous] marks a guest session stored
/// by an older version of the app; it has to sign up or log in to continue.
@freezed
abstract class AuthUser with _$AuthUser {
  const factory AuthUser({
    required String id,
    required bool isAnonymous,
    String? email,

    /// Full name given at sign-up, or what GitHub shares.
    String? fullName,

    /// Profile picture, when there is one.
    String? avatarUrl,
  }) = _AuthUser;

  const AuthUser._();

  /// What the Account dialog and the avatar show for a signed-in user.
  String? get label {
    for (final value in [fullName, email]) {
      if (value != null && value.isNotEmpty) return value;
    }
    return null;
  }
}
