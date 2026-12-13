import 'package:api_caffeine/modules/environments/environments.dart';

/// Look up the exact parsed key before expanding nested variables. Bracket
/// notation supports keys that cannot be interpolated as {{name}}.
Set<String> unresolvedPipelineVariable(Map<String, String> values, String key) {
  final value = values[key];
  return value == null
      ? {key}
      : VariableResolver(values).resolve(value).unresolved;
}

Map<String, String> expandPipelineEnvironment(
  Map<String, String> values, {
  Iterable<String>? keys,
}) {
  final resolver = VariableResolver(values);
  final expanded = <String, String>{};
  for (final key in keys ?? values.keys) {
    final value = values[key];
    if (value == null) continue;
    final resolved = resolver.resolve(value);
    if (resolved.unresolved.isEmpty) expanded[key] = resolved.text;
  }
  return expanded;
}
