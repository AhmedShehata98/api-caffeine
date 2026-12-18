import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:api_caffeine/core/database/supabase_failure_mapper.dart';
import 'package:api_caffeine/core/error/failure.dart';

void main() {
  test('maps AuthException to AuthFailure with its message', () {
    final failure = mapSupabaseError(const AuthException('Invalid login'));

    expect(failure, isA<AuthFailure>());
    expect(failure.message, 'Invalid login');
  });

  test('maps PostgrestException to StorageFailure', () {
    final failure = mapSupabaseError(const PostgrestException(message: 'boom'));

    expect(failure, isA<StorageFailure>());
    expect(failure.message, 'boom');
  });

  test('an RLS detail that quotes the row is never shown', () {
    final failure = mapSupabaseError(
      const PostgrestException(
        message: 'new row violates row-level security policy for table "x"',
        code: '42501',
        details: 'Failing row contains (a1, secret-looking value).',
      ),
    );

    expect(failure.message, 'Permission denied for this action');
    expect((failure as PermissionFailure).code, 'permission_denied');
  });

  test('maps RLS rejection (42501) to a friendly PermissionFailure', () {
    final failure = mapSupabaseError(
      const PostgrestException(
        message: 'new row violates row-level security policy for table "x"',
        code: '42501',
      ),
    );

    expect(failure, isA<PermissionFailure>());
    expect(failure.message, 'Permission denied for this action');
    expect((failure as PermissionFailure).code, 'permission_denied');
  });

  test('keeps the message and code of an RPC permission error', () {
    final failure = mapSupabaseError(
      const PostgrestException(
        message: 'Only the owner can delete the organization.',
        code: '42501',
        details: 'owner_protected',
      ),
    );

    expect(failure, isA<PermissionFailure>());
    expect(failure.message, 'Only the owner can delete the organization.');
    expect((failure as PermissionFailure).code, 'owner_protected');
  });

  test('maps retryable auth fetch errors to NetworkFailure', () {
    final failure = mapSupabaseError(AuthRetryableFetchException());

    expect(failure, isA<NetworkFailure>());
  });

  test('maps socket and timeout errors to NetworkFailure', () {
    expect(
      mapSupabaseError(const SocketException('down')),
      isA<NetworkFailure>(),
    );
    expect(mapSupabaseError(TimeoutException('slow')), isA<NetworkFailure>());
  });

  test('maps anything else to UnexpectedFailure', () {
    expect(mapSupabaseError(StateError('x')), isA<UnexpectedFailure>());
  });
}
