import 'package:api_caffeine/core/error/failure.dart';
import 'package:api_caffeine/modules/environments/environments.dart';
import 'package:api_caffeine/modules/requests/models/http_request_draft.dart';
import 'package:api_caffeine/modules/requests/models/request_auth.dart';

/// Names of secret variables of [environment] that have no value on this
/// device (they were set on another computer).
Set<String> missingSecretNames(Environment? environment) => {
  for (final v in environment?.variables ?? const <EnvironmentVariable>[])
    if (v.enabled && v.secret && v.missingOnDevice && v.key.trim().isNotEmpty)
      v.key.trim(),
};

/// The text of every enabled part of [draft] that may contain `{{variables}}`.
Iterable<String> _texts(HttpRequestDraft draft) sync* {
  yield draft.url;
  for (final row in [...draft.params, ...draft.headers, ...draft.body.fields]) {
    if (!row.enabled) continue;
    yield row.key;
    yield row.value;
  }
  yield draft.body.text;
  switch (draft.auth) {
    case NoAuth():
      break;
    case BearerAuth(:final token):
      yield token;
    case BasicAuth(:final username, :final password):
      yield username;
      yield password;
    case ApiKeyAuth(:final name, :final value):
      yield name;
      yield value;
  }
}

/// A failure when [draft] uses a secret that is not set on this device, so
/// sending would put the literal `{{name}}` on the wire. Null when it is fine.
Failure? missingSecretFailure(HttpRequestDraft draft, Set<String> missing) {
  if (missing.isEmpty) return null;
  for (final text in _texts(draft)) {
    for (final name in VariableResolver.namesIn(text)) {
      if (missing.contains(name)) {
        return MissingSecretFailure(
          'Request requires a secret that is not set on this device ("$name"). '
          'Set it in Environments.',
        );
      }
    }
  }
  return null;
}
