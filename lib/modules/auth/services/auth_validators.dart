import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';

const minPasswordLength = 8;
const emailCodeLength = 6;
const maxAvatarBytes = 2 * 1024 * 1024;
const avatarExtensions = ['png', 'jpg', 'jpeg', 'webp'];

final _email = RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$');
final _code = RegExp(r'^[0-9]{6}$');

ValidationFailure? validateFullName(String value) {
  final name = value.trim();
  if (name.isEmpty) return const ValidationFailure('Enter your full name.');
  if (name.length > 255) {
    return const ValidationFailure('Use 255 characters or fewer.');
  }
  return null;
}

ValidationFailure? validateEmail(String value) => _email.hasMatch(value.trim())
    ? null
    : const ValidationFailure('Enter a valid email address.');

/// For logging in: an old password may not follow today's rules.
ValidationFailure? validatePasswordGiven(String value) =>
    value.isEmpty ? const ValidationFailure('Enter your password.') : null;

/// For a new password.
ValidationFailure? validateNewPassword(String value) =>
    value.length < minPasswordLength
    ? const ValidationFailure('Use at least $minPasswordLength characters.')
    : null;

ValidationFailure? validateEmailCode(String value) =>
    _code.hasMatch(value.trim())
    ? null
    : const ValidationFailure('Enter the $emailCodeLength-digit code.');

ValidationFailure? validateAvatar(AvatarImage image) {
  if (!avatarExtensions.contains(image.extension)) {
    return const ValidationFailure('Choose a PNG, JPEG or WebP picture.');
  }
  if (image.bytes.length > maxAvatarBytes) {
    return const ValidationFailure('Choose a picture up to 2 MB.');
  }
  return null;
}
