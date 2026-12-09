import 'package:api_caffeine/modules/environments/environments.dart';

/// Propagates secrecy through references between environment variables.
Set<String> pipelineSecretKeys(
  Map<String, String> values,
  Set<String> secrets,
) {
  final result = {...secrets};
  var changed = true;
  while (changed) {
    changed = false;
    for (final entry in values.entries) {
      if (!result.contains(entry.key) &&
          VariableResolver.namesIn(entry.value).any(result.contains)) {
        result.add(entry.key);
        changed = true;
      }
    }
  }
  return result;
}
