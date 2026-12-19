import 'dart:convert';
import 'dart:io';

import 'package:supabase_flutter/supabase_flutter.dart';

/// Where the local Supabase stack shows the emails it "sends".
const _mailUrl = 'http://127.0.0.1:54324';

int _count = 0;

/// Creates and confirms a fresh account on the local stack, the way the app
/// does: sign up, read the emailed 6-digit code, verify it.
Future<SupabaseClient> signUpLocalAccount(String url, String key) async {
  final client = SupabaseClient(
    url,
    key,
    authOptions: const AuthClientOptions(authFlowType: AuthFlowType.implicit),
  );
  final email =
      'it-${DateTime.now().microsecondsSinceEpoch}-${++_count}@api-caffeine.local';
  await client.auth.signUp(
    email: email,
    password: 'password123',
    data: {'full_name': 'Integration User $_count'},
  );
  await client.auth.verifyOTP(
    email: email,
    token: await readLocalEmailCode(email),
    type: OtpType.signup,
  );
  return client;
}

/// The code in the newest local email to [email]. Waits up to 10 seconds for
/// it to arrive. With [after], waits for a newer email than the one with that
/// code.
Future<String> readLocalEmailCode(String email, {String? after}) async {
  final deadline = DateTime.now().add(const Duration(seconds: 10));
  while (DateTime.now().isBefore(deadline)) {
    final found = await _getJson(
      '/api/v1/search?query=${Uri.encodeQueryComponent('to:"$email"')}',
    );
    final messages = found['messages'] as List<dynamic>;
    if (messages.isNotEmpty) {
      final id = (messages.first as Map<String, dynamic>)['ID'];
      final message = await _getJson('/api/v1/message/$id');
      final code = RegExp(r'\b\d{6}\b')
          .firstMatch(message['Text'] as String)
          ?.group(0);
      if (code != null && code != after) return code;
    }
    await Future<void>.delayed(const Duration(milliseconds: 100));
  }
  throw StateError('No code was emailed to $email.');
}

Future<Map<String, dynamic>> _getJson(String path) async {
  final client = HttpClient();
  try {
    final request = await client.getUrl(Uri.parse('$_mailUrl$path'));
    final response = await request.close();
    final body = await utf8.decodeStream(response);
    return jsonDecode(body) as Map<String, dynamic>;
  } finally {
    client.close();
  }
}
