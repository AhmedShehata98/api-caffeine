import 'package:flutter_test/flutter_test.dart';
import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/key_value.dart';
import 'package:api_caffeine/modules/requests/models/request_auth.dart';
import 'package:api_caffeine/modules/requests/services/missing_secret_check.dart';

void main() {
  const env = Environment(
    id: 'e',
    projectId: 'p',
    name: 'Prod',
    variables: [
      EnvironmentVariable(key: 'baseUrl', value: 'http://x'),
      EnvironmentVariable(key: 'token', secret: true, missingOnDevice: true),
      EnvironmentVariable(key: 'have', value: 'v', secret: true),
    ],
  );

  test('only secrets without a local value are missing', () {
    expect(missingSecretNames(env), {'token'});
    expect(missingSecretNames(null), isEmpty);
  });

  test('blocks a request that uses a missing secret', () {
    const draft = HttpRequestDraft(
      url: '{{baseUrl}}/me',
      auth: RequestAuth.bearer(token: '{{token}}'),
    );

    final failure = missingSecretFailure(draft, missingSecretNames(env));

    expect(failure, isA<ValidationFailure>());
    expect(
      failure!.message,
      startsWith('Request requires a secret that is not set on this device'),
    );
  });

  test('ignores disabled rows and secrets that are set', () {
    const draft = HttpRequestDraft(
      url: '{{baseUrl}}/me?k={{have}}',
      headers: [KeyValue(key: 'X', value: '{{token}}', enabled: false)],
    );

    expect(missingSecretFailure(draft, missingSecretNames(env)), isNull);
  });
}
