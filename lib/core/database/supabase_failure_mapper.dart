import 'dart:async';
import 'dart:io';

import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/error/failure.dart';

/// Maps an exception thrown by the Supabase client to a [Failure].
/// Used by repository implementations so infrastructure errors never reach the UI.
Failure mapSupabaseError(Object error) {
  return switch (error) {
    AuthRetryableFetchException() => const NetworkFailure(_offlineMessage),
    AuthException(:final message) => AuthFailure(message),
    PostgrestException(code: '42501') && final e => _permission(e),
    PostgrestException(:final message, :final details) => StorageFailure(
      message,
      reason: details is String && details.isNotEmpty ? details : null,
    ),
    SocketException() ||
    TimeoutException() ||
    HttpException() => const NetworkFailure(_offlineMessage),
    _ => const UnexpectedFailure(),
  };
}

const _offlineMessage = 'Cannot reach the server. Check your connection.';

const permissionDeniedMessage = 'Permission denied for this action';

final _errorCode = RegExp(r'^[a-z][a-z0-9_]*$');

/// 42501 comes from Row Level Security (raw text, whose detail can quote the
/// rejected row) or from an RPC that raised a friendly message with a
/// snake_case `detail` code. Only the latter is shown as is.
Failure _permission(PostgrestException error) {
  final detail = error.details;
  if (detail is String && _errorCode.hasMatch(detail)) {
    return PermissionFailure(error.message, code: detail);
  }
  return const PermissionFailure(permissionDeniedMessage);
}
