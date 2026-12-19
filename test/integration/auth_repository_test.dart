@Tags(['integration'])
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart'
    show GotrueAsyncStorage, AuthClientOptions, SupabaseClient;
import 'package:api_caffeine/modules/auth/auth.dart';
import 'package:api_caffeine/modules/auth/repositories/auth_repository_impl.dart';

import 'support/local_account.dart';

/// Runs the real email sign-in flows against local Supabase. See
/// `supabase_repositories_test.dart` for how to run it.
const _url = String.fromEnvironment('SUPABASE_URL');
const _key = String.fromEnvironment('SUPABASE_ANON_KEY');

const _password = 'first-password';

class _MemoryStorage extends GotrueAsyncStorage {
  final _values = <String, String>{};

  @override
  Future<String?> getItem({required String key}) async => _values[key];

  @override
  Future<void> removeItem({required String key}) async => _values.remove(key);

  @override
  Future<void> setItem({required String key, required String value}) async =>
      _values[key] = value;
}

/// A client in the same auth mode (PKCE) as the app.
SupabaseClient _client() {
  final client = SupabaseClient(
    _url,
    _key,
    authOptions: AuthClientOptions(pkceAsyncStorage: _MemoryStorage()),
  );
  addTearDown(client.dispose);
  return client;
}

int _count = 0;
String _newEmail() =>
    'auth-${DateTime.now().microsecondsSinceEpoch}-${++_count}'
    '@api-caffeine.local';

/// Signs up and confirms an account. Returns the code that was used.
Future<String> _createAccount(AuthRepositoryImpl auth, String email) async {
  final sent = await auth.signUp(
    fullName: 'Maya Lin',
    email: email,
    password: _password,
  );
  expect(sent.failureOrNull, isNull);
  final code = await readLocalEmailCode(email);
  final verified = await auth.verifyEmailCode(
    email: email,
    code: code,
    purpose: EmailCodePurpose.signUp,
  );
  expect(verified.failureOrNull, isNull);
  return code;
}

void main() {
  final skip = _url.isEmpty || _key.isEmpty
      ? 'Set SUPABASE_URL and SUPABASE_ANON_KEY to run against local Supabase.'
      : null;

  test('sign up needs the emailed code and fills the profile', () async {
    final client = _client();
    final auth = AuthRepositoryImpl(client);
    final email = _newEmail();
    await auth.signUp(fullName: 'Maya Lin', email: email, password: _password);
    expect(auth.currentUser, isNull);

    final early = await auth.signInWithPassword(
      email: email,
      password: _password,
    );
    expect(early.failureOrNull, isA<EmailNotConfirmedFailure>());

    final code = await readLocalEmailCode(email);
    final wrong = await auth.verifyEmailCode(
      email: email,
      code: code == '111111' ? '222222' : '111111',
      purpose: EmailCodePurpose.signUp,
    );
    expect(wrong.failureOrNull?.message, contains('wrong or has expired'));

    final user = (await auth.verifyEmailCode(
      email: email,
      code: code,
      purpose: EmailCodePurpose.signUp,
    )).valueOrNull!;
    expect((user.email, user.fullName), (email, 'Maya Lin'));

    final row = await client
        .from('users')
        .select('email, full_name, avatar_url')
        .eq('id', user.id)
        .single();
    expect(row, {'email': email, 'full_name': 'Maya Lin', 'avatar_url': null});
  }, skip: skip);

  test('a registered email is reported, and a wrong password too', () async {
    final email = _newEmail();
    await _createAccount(AuthRepositoryImpl(_client()), email);

    final auth = AuthRepositoryImpl(_client());
    final again = await auth.signUp(
      fullName: 'Someone Else',
      email: email,
      password: 'another-password',
    );
    expect(again.failureOrNull?.message, contains('already has an account'));

    final wrong = await auth.signInWithPassword(
      email: email,
      password: 'not-the-password',
    );
    expect(wrong.failureOrNull?.message, 'Wrong email or password.');
    final right = await auth.signInWithPassword(
      email: email,
      password: _password,
    );
    expect(right.valueOrNull?.email, email);
  }, skip: skip);

  test('a reset code replaces the password', () async {
    final email = _newEmail();
    final signUpCode = await _createAccount(
      AuthRepositoryImpl(_client()),
      email,
    );
    // Local Supabase allows one email per second to an address.
    await Future<void>.delayed(const Duration(milliseconds: 1500));

    final auth = AuthRepositoryImpl(_client());
    expect((await auth.sendPasswordReset(email)).failureOrNull, isNull);
    final opened = await auth.verifyEmailCode(
      email: email,
      code: await readLocalEmailCode(email, after: signUpCode),
      purpose: EmailCodePurpose.passwordReset,
    );
    expect(opened.failureOrNull, isNull);
    final updated = await auth.updatePassword('second-password');
    expect(updated.failureOrNull, isNull);

    final later = AuthRepositoryImpl(_client());
    expect(
      (await later.signInWithPassword(
        email: email,
        password: _password,
      )).isSuccess,
      isFalse,
    );
    expect(
      (await later.signInWithPassword(
        email: email,
        password: 'second-password',
      )).isSuccess,
      isTrue,
    );
  }, skip: skip);

  test('an unconfirmed account can get a new code', () async {
    final auth = AuthRepositoryImpl(_client());
    final email = _newEmail();
    await auth.signUp(fullName: 'Maya Lin', email: email, password: _password);
    final first = await readLocalEmailCode(email);
    await Future<void>.delayed(const Duration(milliseconds: 1500));
    final resent = await auth.resendEmailCode(
      email: email,
      purpose: EmailCodePurpose.signUp,
    );
    expect(resent.failureOrNull, isNull);
    final opened = await auth.verifyEmailCode(
      email: email,
      code: await readLocalEmailCode(email, after: first),
      purpose: EmailCodePurpose.signUp,
    );
    expect(opened.failureOrNull, isNull);
  }, skip: skip);

  test('a picture is stored, public and copied to the profile', () async {
    final client = _client();
    final auth = AuthRepositoryImpl(client);
    await _createAccount(auth, _newEmail());
    final bytes = base64Decode(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGA'
      'WjR9awAAAABJRU5ErkJggg==',
    );
    final uploaded = await auth.uploadAvatar(
      AvatarImage(bytes: bytes, extension: 'png'),
    );
    expect(uploaded.failureOrNull, isNull);
    final url = uploaded.valueOrNull!.avatarUrl!;

    final row = await client
        .from('users')
        .select('avatar_url')
        .eq('id', uploaded.valueOrNull!.id)
        .single();
    expect(row['avatar_url'], url);

    final http = HttpClient();
    addTearDown(http.close);
    final response = await (await http.getUrl(Uri.parse(url))).close();
    expect(response.statusCode, 200);
    expect(response.headers.contentType?.mimeType, 'image/png');
    await response.drain<void>();
  }, skip: skip);
}
