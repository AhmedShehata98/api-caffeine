// Writes migration/fixtures/auth.json from the running Dart code. Run:
//   flutter test test/migration/slice3_auth_fixtures_test.dart
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/modules/auth/models/auth_user.dart';
import 'package:api_caffeine/modules/auth/models/avatar_image.dart';
import 'package:api_caffeine/modules/auth/repositories/auth_repository_impl.dart';
import 'package:api_caffeine/modules/auth/services/auth_validators.dart';
import 'package:api_caffeine/modules/organization/services/invite_link.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart' as s;

Map<String, Object?> _failure(Failure f) => {
  'kind': _kind(f),
  'message': f.message,
  if (f is PermissionFailure) 'code': f.code,
  if (f is StorageFailure && f.reason != null) 'reason': f.reason,
};

String _kind(Failure f) {
  final name = f.runtimeType.toString();
  return switch (name) {
    'NetworkFailure' => 'network',
    'StorageFailure' => 'storage',
    'ValidationFailure' => 'validation',
    'AuthFailure' => 'auth',
    'PermissionFailure' => 'permission',
    'UnexpectedFailure' => 'unexpected',
    'EmailNotConfirmedFailure' => 'emailNotConfirmed',
    'GitHubAccountExistsFailure' => 'githubAccountExists',
    _ => name,
  };
}

Map<String, Object?> _nullable(Failure? f) => f == null ? {} : _failure(f);

void main() {
  test('write auth fixtures', () {
    final texts = <String>[
      '', ' ', 'Maya Lin', ' a ', 'x' * 255, 'x' * 256, '${' ' * 3}${'x' * 255}${' ' * 3}',
      'maya@acme.dev', ' maya@acme.dev ', 'maya@acme', 'a b@c.d', '@x.y', 'a@@b.c', 'a@b.c.d',
      '12345678', '1234567', '123456', '12345', '1234567', '12 456', ' 123456 ', '12345a',
      '١٢٣٤٥٦',
    ];
    final validators = <String, Map<String, Object?>>{
      for (final t in texts)
        t: {
          'fullName': _nullable(validateFullName(t)),
          'email': _nullable(validateEmail(t)),
          'passwordGiven': _nullable(validatePasswordGiven(t)),
          'newPassword': _nullable(validateNewPassword(t)),
          'emailCode': _nullable(validateEmailCode(t)),
        },
    };

    Map<String, Object?> avatar(String ext, int size) => {
      'extension': ext,
      'size': size,
      'result': _nullable(
        validateAvatar(AvatarImage(bytes: Uint8List(size), extension: ext)),
      ),
    };
    final avatars = [
      avatar('png', 10), avatar('jpg', 10), avatar('jpeg', 10), avatar('webp', 10),
      avatar('gif', 10), avatar('PNG', 10), avatar('png', 2 * 1024 * 1024),
      avatar('png', 2 * 1024 * 1024 + 1), avatar('', 0),
    ];

    final errors = <Map<String, Object?>>[];
    void auth(String? code, String? status, String message) {
      final e = s.AuthException(message, statusCode: status, code: code);
      errors.add({
        'input': {'type': 'auth', 'code': code, 'statusCode': status, 'message': message},
        'email': _failure(mapEmailAuthError(e)),
        'github': _failure(mapAuthError(e)),
      });
    }

    void other(String type, Object error, [Map<String, Object?> extra = const {}]) {
      errors.add({
        'input': {'type': type, ...extra},
        'email': _failure(mapEmailAuthError(error)),
        'github': _failure(mapAuthError(error)),
      });
    }

    for (final code in [
      'invalid_credentials', 'email_not_confirmed', 'otp_expired', 'weak_password',
      'same_password', 'email_exists', 'user_already_exists', 'email_address_invalid',
      'validation_failed', 'over_email_send_rate_limit', 'over_request_rate_limit',
      'signup_disabled', 'email_provider_disabled', 'identity_already_exists',
      'provider_disabled', 'manual_linking_disabled', 'unknown_code',
    ]) {
      auth(code, '400', 'Some server message');
    }
    auth(null, null, 'User already registered');
    auth(null, null, 'Identity is already linked to another user');
    auth('server_error', 'access_denied', 'The user denied access');
    auth('access_denied', null, 'Access denied');
    auth(null, null, 'Provider is not enabled');
    auth(null, null, 'rate_limit hit');
    auth(null, null, 'Totally different');
    other('authRetryable', s.AuthRetryableFetchException(message: 'offline'));
    other('socket', const SocketException('x'));
    other('timeout', TimeoutException('x'));
    other('http', const HttpException('x'));
    other('other', StateError('x'));
    other('postgrest', const s.PostgrestException(message: 'boom', code: '23505', details: 'Key exists'), {'code': '23505', 'message': 'boom', 'details': 'Key exists'});
    other('postgrest', const s.PostgrestException(message: 'boom', code: '23505'), {'code': '23505', 'message': 'boom', 'details': null});
    other('postgrest', const s.PostgrestException(message: 'boom', code: '23505', details: ''), {'code': '23505', 'message': 'boom', 'details': ''});
    other('postgrest', const s.PostgrestException(message: 'new row violates', code: '42501', details: 'Failing row (secret)'), {'code': '42501', 'message': 'new row violates', 'details': 'Failing row (secret)'});
    other('postgrest', const s.PostgrestException(message: 'Only owners', code: '42501', details: 'owner_required'), {'code': '42501', 'message': 'Only owners', 'details': 'owner_required'});
    other('postgrest', const s.PostgrestException(message: 'x', code: '42501', details: 'Not_Snake'), {'code': '42501', 'message': 'x', 'details': 'Not_Snake'});

    const users = [
      {'fullName': 'Maya', 'email': 'm@x.y'},
      {'fullName': '', 'email': 'm@x.y'},
      {'fullName': null, 'email': 'm@x.y'},
      {'fullName': null, 'email': ''},
      {'fullName': null, 'email': null},
    ];
    final labels = [
      for (final u in users)
        {
          ...u,
          'label': AuthUser(
            id: 'u',
            isAnonymous: false,
            fullName: u['fullName'],
            email: u['email'],
          ).label,
        },
    ];

    final invites = <String>[
      'api-caffeine://invite/abcDEF123_-xyz01', 'api-caffeine://invite/abc', 'api-caffeine://invite/',
      'api-caffeine://invite/a/b', 'api-caffeine://invite', 'api-caffeine://other/abc',
      'abcdefghijklmnop', 'abcdefghijklmno', 'abc def ghijklmnop', ' abcdefghijklmnop ',
      'https://x.y/abcdefghijklmnop', '', '   ', 'api-caffeine://invite/abcdefghijklmnop?x=1',
      'API-CAFFEINE://invite/abcdefghijklmnop', 'abc-def_ghi-jkl_mnop', 'abc/def/ghijklmnopqr',
    ];

    final out = {
      'validators': validators,
      'avatars': avatars,
      'errors': errors,
      'labels': labels,
      'invites': {for (final i in invites) i: parseInviteToken(i)},
      'constants': {
        'minPasswordLength': minPasswordLength,
        'emailCodeLength': emailCodeLength,
        'maxAvatarBytes': maxAvatarBytes,
        'avatarExtensions': avatarExtensions,
        'authRedirectUrl': authRedirectUrl,
        'permissionDeniedMessage': permissionDeniedMessage,
      },
    };
    File('migration/fixtures/auth.json').writeAsStringSync(
      const JsonEncoder.withIndent('  ').convert(out),
    );
  });
}
